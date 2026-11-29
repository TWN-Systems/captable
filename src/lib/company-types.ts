/**
 * Company / entity types by country.
 *
 * The United States list keeps the values the app has always stored (llc, c-corp, s-corp, other),
 * so existing company records and the cap table history that references them stay valid.
 *
 * The Australian list uses the entity names the Australian Business Register publishes (ABN Lookup,
 * "Entity types"), which are the same names ASIC uses on the companies register, plus the
 * non-ABN entity names for businesses that are not registered with ASIC (individual/sole trader,
 * partnership, trust).
 */
export interface CompanyTypeOption {
  value: string;
  label: string;
}

export const companyTypesUs: CompanyTypeOption[] = [
  { value: "llc", label: "LLC - Limited Liability Company" },
  { value: "c-corp", label: "C-Corp - C Corporation" },
  { value: "s-corp", label: "S-Corp - S Corporation" },
  { value: "other", label: "Others or International" },
];

export const companyTypesAu: CompanyTypeOption[] = [
  {
    value: "australian-private-company",
    label: "Australian Private Company (Pty Ltd)",
  },
  {
    value: "australian-public-company",
    label: "Australian Public Company (Ltd)",
  },
  {
    value: "australian-limited-partnership",
    label: "Australian Limited Partnership",
  },
  {
    value: "australian-incorporated-association",
    label: "Australian Incorporated Association",
  },
  {
    value: "australian-unincorporated-association",
    label: "Australian Unincorporated Association",
  },
  {
    value: "australian-statutory-trust",
    label: "Australian Statutory Trust",
  },
  {
    value: "australian-managed-investment-trust",
    label: "Australian Managed Investment Trust",
  },
  { value: "australian-charity", label: "Australian Charity" },
  {
    value: "australian-other-ngo",
    label: "Australian Other Non-Governmental Organisation",
  },
  { value: "foreign-company", label: "Foreign Company" },
  { value: "australian-foreign-company", label: "Australian Foreign Company" },
  { value: "individual-sole-trader", label: "Individual / Sole Trader" },
  {
    value: "partnership",
    label: "Partnership (not registered with ASIC)",
  },
  { value: "trust", label: "Trust (not registered with ASIC)" },
  { value: "other", label: "Others or International" },
];

/** The entity types to offer for a given country of incorporation. */
export function getCompanyTypes(countryCode?: string | null): CompanyTypeOption[] {
  return (countryCode ?? "").toUpperCase() === "AU" ? companyTypesAu : companyTypesUs;
}

/**
 * The label for an entity type that is already stored — used when an existing record is edited, so
 * a company created before this change still shows something meaningful.
 */
export function getCompanyTypeLabel(
  value: string | null | undefined,
  countryCode?: string | null,
): string {
  if (!value) return "";
  const options = getCompanyTypes(countryCode);
  return options.find((option) => option.value === value)?.label ?? value;
}
