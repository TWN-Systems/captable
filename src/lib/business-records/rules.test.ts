import { describe, it, expect } from "vitest";
import { identifierTypesFor, obligationGuidance, parseRecordDate, toCsv } from "./rules";
import { officerSchema, identifierSchema, obligationSchema } from "../../trpc/routers/records-router/schema";

describe("business records", () => {
  it("offers AU identifiers without invented BRN or personal TFN", () => {
    expect(identifierTypesFor("AU").map(row => row.value)).toEqual(["abn", "acn", "gst", "other"]);
  });
  it("retains US identifiers", () => {
    expect(identifierTypesFor("US").map(row => row.value)).toContain("ein");
    expect(identifierTypesFor("US").map(row => row.value)).not.toContain("abn");
  });
  it("does not treat unknown countries as Australia", () => {
    expect(identifierTypesFor("NZ").map(row => row.value)).toEqual(["other"]);
    expect(obligationGuidance("NZ")).toEqual([]);
  });
  it("accepts leap day and stores dates as UTC midnight", () => {
    expect(parseRecordDate("2024-02-29")?.toISOString()).toBe("2024-02-29T00:00:00.000Z");
  });
  it.each(["2025-02-29", "2026-02-30", "2026-13-01", "2026-00-01", "2026-01-00", "2026-01-01T00:00:00Z", "garbage"])("rejects invalid date %s", value => {
    expect(parseRecordDate(value)).toBeNull();
  });
  it("requires an appointment date and validates email", () => {
    expect(officerSchema.safeParse({ name: "A", role: "director", appointedAt: "2026-01-01", email: "bad" }).success).toBe(false);
    expect(officerSchema.safeParse({ name: "A", role: "director" }).success).toBe(false);
    expect(officerSchema.safeParse({ name: "A", role: "director", appointedAt: "2026-01-01" }).success).toBe(true);
  });
  it("requires a confirmed source and deadline for reminders", () => {
    const reminder = { title: "Annual review", dueAt: "2026-12-01" };
    expect(obligationSchema.safeParse(reminder).success).toBe(false);
    expect(obligationSchema.safeParse({ ...reminder, reference: "ASIC notice" }).success).toBe(true);
  });
  it("rejects client-supplied tenant identifiers", () => {
    expect(obligationSchema.safeParse({ title: "Review", dueAt: "2026-12-01", reference: "Notice", companyId: "other-company" }).success).toBe(false);
  });
  it("validates ABN and ACN on the server", () => {
    const check = (type: "abn" | "acn", value: string) => identifierSchema.safeParse({ type, value, status: "registered" }).success;
    expect(check("abn", "51 824 753 556")).toBe(true);
    expect(check("abn", "51 824 753 557")).toBe(false);
    expect(check("acn", "054355618")).toBe(true);
    expect(check("acn", "054355619")).toBe(false);
    expect(check("acn", "000000000")).toBe(false);
  });
  it("checks EIN shape without claiming registry verification", () => {
    expect(identifierSchema.safeParse({ type: "ein", value: "12-3456789", status: "unknown" }).success).toBe(true);
    expect(identifierSchema.safeParse({ type: "ein", value: "bad", status: "unknown" }).success).toBe(false);
  });
  it("quotes CSV commas, quotes and embedded line breaks", () => {
    expect(toCsv(["Name"], [['A,"B"\nC']])).toBe('"Name"\r\n"A,""B""\nC"\r\n');
  });
  it.each(["=1+1", "+cmd", "-1+1", "@SUM(A1)", "  =1", "\ttext", "\rtext"])("neutralizes spreadsheet formulas %s", value => {
    expect(toCsv(["Value"], [[value]])).toContain(`"'${value}"`);
  });
});
