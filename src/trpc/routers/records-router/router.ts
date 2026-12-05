import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createTRPCRouter, withAccessControl } from "@/trpc/api/trpc";
import { identifierTypesFor, obligationGuidance, officeholderGuidance, toCsv } from "@/lib/business-records/rules";
import { officerSchema, officerEvidenceSchema, identifierSchema, obligationSchema, obligationStatusSchema, recordDateSchema } from "./schema";

// Restricted to company administrators using the existing company-update permission.
// Every query/mutation rechecks active membership; no client-supplied company id is trusted.
const recordsProcedure = withAccessControl.meta({ policies: { company: { allow: ["update"] } } });

export const recordsRouter = createTRPCRouter({
  overview: recordsProcedure.query(async ({ ctx }) => {
    const companyId = ctx.membership.companyId;
    const company = await ctx.db.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { name: true, incorporationCountry: true, incorporationType: true },
    });
    const [officers, identifiers, obligations] = await Promise.all([
      ctx.db.companyOfficer.findMany({ where: { companyId }, orderBy: [{ role: "asc" }, { name: "asc" }] }),
      ctx.db.companyIdentifier.findMany({ where: { companyId }, orderBy: { type: "asc" } }),
      ctx.db.companyObligation.findMany({ where: { companyId }, orderBy: { dueAt: "asc" } }),
    ]);
    return { company, officers, identifiers, obligations,
      identifierTypes: identifierTypesFor(company.incorporationCountry),
      guidance: obligationGuidance(company.incorporationCountry),
      officeholderGuidance: officeholderGuidance(company.incorporationCountry),
      asOfDate: new Date().toISOString().slice(0, 10),
    };
  }),

  addOfficer: recordsProcedure.input(officerSchema).mutation(async ({ ctx, input }) => ctx.db.$transaction(async tx => {
    const appointedAt = new Date(`${input.appointedAt}T00:00:00Z`);
    if (input.appointingDirectorId) {
      await tx.$queryRaw`SELECT id FROM "CompanyOfficer" WHERE id = ${input.appointingDirectorId} AND "companyId" = ${ctx.membership.companyId} FOR UPDATE`;
      const director = await tx.companyOfficer.findFirst({ where: { id: input.appointingDirectorId, companyId: ctx.membership.companyId, role: "director" } });
      if (!director || (director.appointedAt && director.appointedAt > appointedAt) || (director.resignedAt && director.resignedAt < appointedAt)) throw new TRPCError({ code: "BAD_REQUEST", message: "The appointing director must belong to this company and have served on the alternate's appointment date" });
    }
    return tx.companyOfficer.create({ data: { ...input, appointedAt, proposedEndAt: input.proposedEndAt ? new Date(`${input.proposedEndAt}T00:00:00Z`) : null, companyId: ctx.membership.companyId } });
  })),

  updateOfficerEvidence: recordsProcedure.input(officerEvidenceSchema).mutation(async ({ ctx, input }) => {
    const officer = await ctx.db.companyOfficer.findFirst({ where: { id: input.id, companyId: ctx.membership.companyId } });
    if (!officer) throw new TRPCError({ code: "NOT_FOUND" });
    if (input.directorIdConfirmed && !["director", "alternate_director"].includes(officer.role)) throw new TRPCError({ code: "BAD_REQUEST", message: "Director ID confirmation applies only to directors" });
    if (officer.role !== "alternate_director" && (input.proposedEndAt || input.appointmentTerms)) throw new TRPCError({ code: "BAD_REQUEST", message: "Alternate terms apply only to alternate appointments" });
    const proposedEndAt = input.proposedEndAt ? new Date(`${input.proposedEndAt}T00:00:00Z`) : null;
    if (proposedEndAt && officer.appointedAt && proposedEndAt < officer.appointedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Proposed end cannot precede appointment" });
    await ctx.db.companyOfficer.updateMany({ where: { id: input.id, companyId: ctx.membership.companyId }, data: { consentStatus: input.consentStatus, consentReference: input.consentReference || null, directorIdConfirmed: input.directorIdConfirmed, ...(officer.role === "alternate_director" ? { ...(input.proposedEndAt !== undefined ? { proposedEndAt } : {}), ...(input.appointmentTerms !== undefined ? { appointmentTerms: input.appointmentTerms || null } : {}) } : {}) } });
    return { success: true };
  }),

  // Cessation is preserved in the register rather than deleting the historical appointment.
  ceaseOfficer: recordsProcedure.input(z.object({ id: z.string().min(1), resignedAt: recordDateSchema })).mutation(async ({ ctx, input }) => {
    return ctx.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "CompanyOfficer" WHERE id = ${input.id} AND "companyId" = ${ctx.membership.companyId} FOR UPDATE`;
      const officer = await tx.companyOfficer.findFirst({ where: { id: input.id, companyId: ctx.membership.companyId } });
      if (!officer) throw new TRPCError({ code: "NOT_FOUND" });
      const resignedAt = new Date(`${input.resignedAt}T00:00:00Z`);
      if (officer.appointedAt && resignedAt < officer.appointedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Cessation cannot precede appointment" });
      // ASIC explicitly says an alternate remains appointed when the appointing director is removed.
      // Never force, cascade or infer the alternate's cessation from this change.
      await tx.companyOfficer.updateMany({ where: { id: input.id, companyId: ctx.membership.companyId }, data: { resignedAt } });
      return { success: true };
    });
  }),

  addIdentifier: recordsProcedure.input(identifierSchema).mutation(async ({ ctx, input }) => {
    const company = await ctx.db.company.findUniqueOrThrow({ where: { id: ctx.membership.companyId }, select: { incorporationCountry: true } });
    if (!identifierTypesFor(company.incorporationCountry).some(type => type.value === input.type)) throw new TRPCError({ code: "BAD_REQUEST", message: "Identifier type is not supported for this jurisdiction" });
    return ctx.db.companyIdentifier.create({ data: { ...input, country: company.incorporationCountry, companyId: ctx.membership.companyId } });
  }),

  addObligation: recordsProcedure.input(obligationSchema).mutation(({ ctx, input }) =>
    ctx.db.companyObligation.create({ data: { ...input, kind: "manual", dueAt: new Date(`${input.dueAt}T00:00:00Z`), companyId: ctx.membership.companyId } })
  ),

  setObligationStatus: recordsProcedure.input(obligationStatusSchema).mutation(async ({ ctx, input }) => {
    const result = await ctx.db.companyObligation.updateMany({
      where: { id: input.id, companyId: ctx.membership.companyId },
      data: { status: input.status, completedAt: input.status === "done" ? new Date() : null },
    });
    if (!result.count) throw new TRPCError({ code: "NOT_FOUND" });
    return { success: true };
  }),

  // Internal working exports only, not a representation that statutory registers are complete.
  register: recordsProcedure.input(z.object({ key: z.enum(["officers", "identifiers"]) })).query(async ({ ctx, input }) => {
    const companyId = ctx.membership.companyId;
    let csv: string;
    if (input.key === "officers") {
      const officers = await ctx.db.companyOfficer.findMany({ where: { companyId }, orderBy: { name: "asc" } });
      csv = toCsv(["Name", "Role", "Designation", "Appointed", "Ceased", "Residence country (unverified)", "Address for service", "Email", "Consent status", "Consent evidence", "Director ID confirmation (unverified)", "Appointing director record", "Proposed end", "Written appointment terms"], officers.map(row => [row.name, row.role, row.designation, row.appointedAt?.toISOString().slice(0, 10), row.resignedAt?.toISOString().slice(0, 10), row.residenceCountry, row.addressForService, row.email, row.consentStatus, row.consentReference, row.directorIdConfirmed, row.appointingDirectorId, row.proposedEndAt?.toISOString().slice(0, 10), row.appointmentTerms]));
    } else {
      const identifiers = await ctx.db.companyIdentifier.findMany({ where: { companyId }, orderBy: { type: "asc" } });
      csv = toCsv(["Type", "Value", "Status (unverified)", "Jurisdiction"], identifiers.map(row => [row.type, row.value, row.status, row.country]));
    }
    return { filename: `${input.key}-working-records.csv`, csv };
  }),
});
