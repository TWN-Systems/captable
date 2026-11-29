import { z } from "zod";
import { IDENTIFIER_STATUSES, OFFICER_ROLES, OBLIGATION_STATUSES, parseRecordDate } from "../../../lib/business-records/rules";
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
  email: z.union([z.string().trim().email().max(254), z.literal("")]).optional(),
}).strict();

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
