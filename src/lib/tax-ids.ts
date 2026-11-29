/**
 * Tax identifiers by country, with validation.
 *
 * The Australian identifiers are the ones the Australian Business Register and ASIC issue:
 *   - ABN  — Australian Business Number, 11 digits, issued by the ATO to every entity registered
 *            in the Australian Business Register.
 *   - ACN  — Australian Company Number, 9 digits, issued by ASIC when a body registers as a company
 *            (also ARBN/ARSN/ARFN for bodies registered other than as a company).
 *   - BRN  — Business Registration Number, 9 digits, issued by the ABR to entities registered with a
 *            state or territory business register.
 *   - TFN  — Tax File Number, 9 digits, issued by the ATO to individuals.
 *
 * The United States list keeps the identifiers a US cap table needs (EIN, SSN/ITIN) and, as before,
 * leaves the value free text: US identifiers have no single public checksum that can be verified
 * offline.
 */
export interface TaxIdTypeOption {
  value: string;
  label: string;
  /** Whether the value can be checked offline against a published checksum. */
  verifiable: boolean;
  /** What the value is, for the helper text. */
  description?: string;
}

export const taxIdTypesUs: TaxIdTypeOption[] = [
  {
    value: "ein",
    label: "EIN (Employer Identification Number)",
    verifiable: false,
    description: "9 digits, issued by the IRS",
  },
  {
    value: "ssn",
    label: "SSN / ITIN",
    verifiable: false,
    description: "9 digits, issued by the Social Security Administration",
  },
  { value: "other", label: "Other", verifiable: false },
];

export const taxIdTypesAu: TaxIdTypeOption[] = [
  {
    value: "abn",
    label: "ABN (Australian Business Number)",
    verifiable: true,
    description: "11 digits, issued by the ATO",
  },
  {
    value: "acn",
    label: "ACN (Australian Company Number)",
    verifiable: true,
    description: "9 digits, issued by ASIC",
  },
  {
    value: "brn",
    label: "BRN (Business Registration Number)",
    verifiable: false,
    description: "9 digits, issued by a state or territory business register",
  },
  {
    value: "tfn",
    label: "TFN (Tax File Number)",
    verifiable: false,
    description: "9 digits, issued by the ATO",
  },
  { value: "other", label: "Other", verifiable: false },
];

/** The tax identifier types to offer for a given country. */
export function getTaxIdTypes(countryCode?: string | null): TaxIdTypeOption[] {
  return (countryCode ?? "").toUpperCase() === "AU" ? taxIdTypesAu : taxIdTypesUs;
}

/**
 * Validate an Australian Business Number.
 *
 * Algorithm as published by the ABR (ABN Lookup, "Format of the ABN"): subtract 1 from the first
 * (left-most) digit, multiply each of the 11 digits by its position weight
 * (10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19), sum, and divide by 89 — a remainder of zero means the
 * ABN is valid. Worked example from the ABR: 51 824 753 556 gives a weighted sum of 534, and
 * 534 / 89 leaves no remainder.
 */
export function isValidAbn(value: string): boolean {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{11}$/.test(digits)) return false;
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const numbers = digits.split("").map(Number);
  // The first digit is reduced by one before the weighted sum.
  const adjusted = [(numbers[0] ?? 0) - 1, ...numbers.slice(1)];
  const total = adjusted.reduce(
    (sum, digit, index) => sum + digit * (weights[index] ?? 0),
    0,
  );
  return total % 89 === 0;
}

/**
 * Validate an Australian Company Number.
 *
 * The trailing check digit is (10 - (sum of the first 8 digits weighted 8, 7, 6, 5, 4, 3, 2, 1)
 * mod 10) mod 10. Verified against ACNs published by ASIC (Golden Circle 054 355 618, AFS/Australia
 * Life 140 520 225, Wilsons Advisory 010 529 665, Ornminett 002 733 048, Morrison Securities
 * 001 430 342) — all five validate.
 */
export function isValidAcn(value: string): boolean {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{9}$/.test(digits)) return false;
  const weights = [8, 7, 6, 5, 4, 3, 2, 1];
  const numbers = digits.split("").map(Number);
  const total = numbers
    .slice(0, 8)
    .reduce((sum, digit, index) => sum + digit * (weights[index] ?? 0), 0);
  return (10 - (total % 10)) % 10 === (numbers[8] ?? -1);
}

export interface TaxIdValidation {
  valid: boolean;
  message?: string;
}

/**
 * Check a tax identifier against the rule for its type. Types without a published offline checksum
 * are only checked for shape.
 */
export function validateTaxId(
  type: string | null | undefined,
  value: string | null | undefined,
): TaxIdValidation {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return { valid: true };
  switch (type) {
    case "abn": {
      if (!/^\d{11}$/.test(trimmed.replace(/[\s-]/g, ""))) {
        return { valid: false, message: "An ABN is 11 digits" };
      }
      return isValidAbn(trimmed)
        ? { valid: true }
        : { valid: false, message: "That is not a valid ABN" };
    }
    case "acn": {
      if (!/^\d{9}$/.test(trimmed.replace(/[\s-]/g, ""))) {
        return { valid: false, message: "An ACN is 9 digits" };
      }
      return isValidAcn(trimmed)
        ? { valid: true }
        : { valid: false, message: "That is not a valid ACN" };
    }
    case "brn":
      return /^\d{9}$/.test(trimmed.replace(/[\s-]/g, ""))
        ? { valid: true }
        : { valid: false, message: "A BRN is 9 digits" };
    case "tfn":
      return /^\d{9}$/.test(trimmed.replace(/[\s-]/g, ""))
        ? { valid: true }
        : { valid: false, message: "A TFN is 9 digits" };
    case "ein":
    case "ssn":
      return /^\d{9}$/.test(trimmed.replace(/[\s-]/g, ""))
        ? { valid: true }
        : { valid: false, message: "That identifier is 9 digits" };
    default:
      return { valid: true };
  }
}
