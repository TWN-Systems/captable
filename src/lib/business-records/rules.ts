/** Country-aware labels, not an automatic compliance decision engine. */
export const IDENTIFIER_TYPES: Record<string, { value: string; label: string }[]> = {
  AU: [
    { value: "abn", label: "Australian Business Number (ABN)" },
    { value: "acn", label: "Australian Company Number (ACN)" },
    { value: "gst", label: "GST registration status" },
    { value: "other", label: "Other business identifier" },
  ],
  US: [
    { value: "ein", label: "Employer Identification Number (EIN)" },
    { value: "state_tax", label: "State tax account" },
    { value: "state_registration", label: "State registration number" },
    { value: "other", label: "Other business identifier" },
  ],
};

export function identifierTypesFor(country: string) {
  return IDENTIFIER_TYPES[country.toUpperCase()] ?? [{ value: "other", label: "Business identifier" }];
}

/** A status record is not proof of registration. Never collect personal TFNs here. */
export const IDENTIFIER_STATUSES = ["registered", "not_registered", "pending", "exempt", "unknown"] as const;
export const OFFICER_ROLES = ["director", "alternate_director", "secretary", "officer", "public_officer", "registered_agent", "auditor", "liquidator", "receiver", "trustee", "other"] as const;
export const DIRECTOR_DESIGNATIONS = ["none", "chair", "managing_director", "executive_director", "non_executive_director"] as const;
export const ASIC_OFFICES = ["director", "alternate_director", "secretary"] as const;
export const ROLE_LABELS: Record<string, string> = {
  director: "Director", alternate_director: "Alternate director", secretary: "Company secretary",
  officer: "Corporate officer (US / other)", public_officer: "Public officer (ATO, not an ASIC office)",
  registered_agent: "Registered agent (not a company officeholder)", auditor: "Auditor (external appointment)",
  liquidator: "Liquidator (external administration)", receiver: "Receiver (external appointment)",
  trustee: "Trustee (not a company office)", other: "Other business role",
};
export function officeholderGuidance(country: string) {
  return country.toUpperCase() === "AU" ? {
    url: "https://www.asic.gov.au/for-business-and-companies/companies/company-building-blocks/company-officeholders-directors-and-secretaries",
    note: "ASIC company offices are director and secretary; alternate directors act for an appointing director. Proprietary companies generally need at least one director ordinarily resident in Australia; those with crowd-sourced funding shareholders need at least two directors, with a majority normally living in Australia. A secretary is optional, but if appointed at least one must ordinarily reside in Australia. Public companies need at least three directors (excluding alternates), at least two ordinarily resident in Australia, and at least one secretary ordinarily resident in Australia. Record signed consent and check director-ID obligations before appointment. This app does not verify residency or lodge notices.",
    alternateNote: "ASIC says removing an appointing director does not remove the alternate: the alternate remains unless separately removed. Written appointment records must identify the appointing director, proposed end date if any, and terms/powers. Notify ASIC of appointment within 28 days and changes to the arrangement within 28 days. For cessation with no proposed end date, ASIC describes notification within 28 days; if a proposed end date was recorded, ASIC says it need not be told of the role ending. Check the actual written appointment and current guidance. This app records facts; it does not submit or verify notices.",
    alternateUrl: "https://www.asic.gov.au/for-business-and-companies/companies/company-officeholder-rules-and-changes/alternate-company-directors",
  } : null;
}
export const OBLIGATION_STATUSES = ["open", "done", "not_applicable"] as const;

/** Reminders only: deadlines and applicability must be confirmed by the business/adviser. */
export function obligationGuidance(country: string) {
  if (country.toUpperCase() === "AU") return [
    { title: "Company annual review", note: "Check the ASIC annual statement, invoice and review date. Record the confirmed deadline, not an inferred incorporation anniversary.", url: "https://www.asic.gov.au/for-business-and-companies/companies/company-annual-review" },
    { title: "Solvency resolution and changes to company details", note: "ASIC describes a resolution within two months of the review date, subject to exceptions; changes to details generally need notification within 28 days. Confirm applicability before setting a reminder.", url: "https://www.asic.gov.au/for-business-and-companies/companies/company-annual-review" },
    { title: "GST and activity statements", note: "Registration depends on turnover and business activity; filing frequency and dates depend on your ATO registration. Record the dates from your notice or adviser.", url: "https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/registering-for-gst" },
  ];
  if (country.toUpperCase() === "US") return [
    { title: "State reports and taxes", note: "Requirements depend on entity type and each state in which you operate or are registered. Use the relevant state notice for dates; there is no universal US deadline.", url: "https://www.sba.gov/business-guide/manage-your-business/stay-legally-compliant" },
    { title: "Federal tax and reporting", note: "Confirm obligations with the IRS and your adviser for your entity, workforce and activities. This page does not file returns or determine tax.", url: "https://www.irs.gov/businesses/small-businesses-self-employed" },
    { title: "Beneficial ownership reporting", note: "Consult FinCEN's current guidance for entity exemptions and foreign reporting companies. A share percentage alone does not establish beneficial ownership or a filing obligation.", url: "https://www.fincen.gov/boi" },
  ];
  return [];
}

/** Strict UTC date-only parsing; rejects normalized dates such as February 30. */
export function parseRecordDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function appointmentState(appointed: string | null, ceased: string | null, asOf: string): string {
  if (appointed && appointed > asOf) return "Scheduled appointment";
  if (ceased && ceased <= asOf) return "Cessation recorded";
  if (ceased) return "Cessation scheduled";
  return "No cessation recorded";
}

/** RFC 4180 quoting plus spreadsheet-formula protection for untrusted cells. */
function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
