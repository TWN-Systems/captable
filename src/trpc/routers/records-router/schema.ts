import { z } from "zod";
import { IDENTIFIER_STATUSES, OFFICER_ROLES, DIRECTOR_DESIGNATIONS, OBLIGATION_STATUSES, parseRecordDate } from "../../../lib/business-records/rules";
import { isValidAbn, isValidAcn } from "../../../lib/tax-ids";

const text = z.string().trim().min(1).max(200);
const optionalText = z.string().trim().max(2000).optional();
export const recordDateSchema = z.string().refine(value => parseRecordDate(value) !== null, "Enter a valid date (YYYY-MM-DD)");
export const officerSchema = z.object({
  name: text,
  role: z.enum(OFFICER_ROLES),
  appointedAt: recordDateSchema,
  residenceCountry: z.string().trim().regex(/^[A-Z]{2}$/, "Use a two-letter country code").optional(),
  addressForService: optionalText,
  designation: z.enum(DIRECTOR_DESIGNATIONS).optional(),
  consentStatus: z.enum(["not_recorded", "pending", "on_file"]).default("not_recorded"),
  consentReference: optionalText,
  directorIdConfirmed: z.boolean().default(false),
  appointingDirectorId: z.string().min(1).max(100).optional(),
  proposedEndAt: recordDateSchema.optional(),
  appointmentTerms: optionalText,
  email: z.union([z.string().trim().email().max(254), z.literal("")]).optional(),
}).strict().superRefine((input, ctx) => {
  if (input.role === "alternate_director" && !input.appointingDirectorId) ctx.addIssue({ code: "custom", path: ["appointingDirectorId"], message: "Select the appointing director" });
  if (input.role !== "alternate_director" && input.appointingDirectorId) ctx.addIssue({ code: "custom", path: ["appointingDirectorId"], message: "Only alternate directors have an appointing director" });
  if (input.role !== "alternate_director" && (input.proposedEndAt || input.appointmentTerms)) ctx.addIssue({ code: "custom", path: ["appointmentTerms"], message: "Alternate appointment terms apply only to alternate directors" });
  if (input.proposedEndAt && input.proposedEndAt < input.appointedAt) ctx.addIssue({ code: "custom", path: ["proposedEndAt"], message: "Proposed end cannot precede appointment" });
  if (input.designation && input.designation !== "none" && !["director", "alternate_director"].includes(input.role)) ctx.addIssue({ code: "custom", path: ["designation"], message: "Governance designations apply to director appointments" });
  if (input.consentStatus === "on_file" && !input.consentReference?.trim()) ctx.addIssue({ code: "custom", path: ["consentReference"], message: "Record the signed consent evidence reference" });
});

export const officerEvidenceSchema = z.object({
  id: text,
  consentStatus: z.enum(["not_recorded", "pending", "on_file"]),
  consentReference: optionalText,
  directorIdConfirmed: z.boolean(),
  proposedEndAt: recordDateSchema.nullable().optional(),
  appointmentTerms: optionalText,
}).strict().superRefine((input, ctx) => {
  if (input.consentStatus === "on_file" && !input.consentReference?.trim()) ctx.addIssue({ code: "custom", path: ["consentReference"], message: "Record the signed consent evidence reference" });
});

export const identifierSchema = z.object({
  type: z.enum(["abn", "acn", "gst", "ein", "state_tax", "state_registration", "other"]),
  value: text,
  status: z.enum(IDENTIFIER_STATUSES),
}).strict().superRefine((input, ctx) => {
  if (input.type === "abn" && !isValidAbn(input.value)) ctx.addIssue({ code: "custom", path: ["value"], message: "ABN checksum or format is invalid" });
  if (input.type === "acn" && (!isValidAcn(input.value) || /^0+$/.test(input.value.replace(/[\s-]/g, "")))) ctx.addIssue({ code: "custom", path: ["value"], message: "ACN checksum or format is invalid" });
  if (input.type === "ein" && !/^\d{2}-?\d{7}$/.test(input.value)) ctx.addIssue({ code: "custom", path: ["value"], message: "An EIN has nine digits (XX-XXXXXXX)" });
});

export const obligationSchema = z.object({
  title: text,
  authority: z.string().trim().max(200).optional(),
  dueAt: recordDateSchema,
  reference: z.string().trim().min(1, "Record the notice or adviser confirming this date").max(2000),
  notes: optionalText,
}).strict();
export const obligationStatusSchema = z.object({ id: text, status: z.enum(OBLIGATION_STATUSES) }).strict();
