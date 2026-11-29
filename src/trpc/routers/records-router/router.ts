import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createTRPCRouter, withAccessControl } from "@/trpc/api/trpc";
import { identifierTypesFor, obligationGuidance, toCsv } from "@/lib/business-records/rules";
import { officerSchema, identifierSchema, obligationSchema, obligationStatusSchema, recordDateSchema } from "./schema";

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
    };
  }),

  addOfficer: recordsProcedure.input(officerSchema).mutation(({ ctx, input }) =>
    ctx.db.companyOfficer.create({ data: { ...input, appointedAt: new Date(`${input.appointedAt}T00:00:00Z`), companyId: ctx.membership.companyId } })
  ),

  // Cessation is preserved in the register rather than deleting the historical appointment.
  ceaseOfficer: recordsProcedure.input(z.object({ id: z.string().min(1), resignedAt: recordDateSchema })).mutation(async ({ ctx, input }) => {
    const officer = await ctx.db.companyOfficer.findFirst({ where: { id: input.id, companyId: ctx.membership.companyId } });
    if (!officer) throw new TRPCError({ code: "NOT_FOUND" });
    const resignedAt = new Date(`${input.resignedAt}T00:00:00Z`);
    if (officer.appointedAt && resignedAt < officer.appointedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Cessation cannot precede appointment" });
    await ctx.db.companyOfficer.updateMany({ where: { id: input.id, companyId: ctx.membership.companyId }, data: { resignedAt } });
    return { success: true };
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
      csv = toCsv(["Name", "Role", "Appointed", "Ceased", "Residence country", "Address for service", "Email"], officers.map(row => [row.name, row.role, row.appointedAt?.toISOString().slice(0, 10), row.resignedAt?.toISOString().slice(0, 10), row.residenceCountry, row.addressForService, row.email]));
    } else {
      const identifiers = await ctx.db.companyIdentifier.findMany({ where: { companyId }, orderBy: { type: "asc" } });
      csv = toCsv(["Type", "Value", "Status (unverified)", "Jurisdiction"], identifiers.map(row => [row.type, row.value, row.status, row.country]));
    }
    return { filename: `${input.key}-working-records.csv`, csv };
  }),
});
