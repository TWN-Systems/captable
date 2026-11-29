/**
 * Currencies a company can report its cap table in.
 *
 * Each currency carries the locale its amounts should be formatted with, so an Australian company
 * shows "A$1,234.50" rather than a bare "$1,234.50", and a euro company shows "1.234,50 €".
 * The codes are ISO 4217.
 */
export interface CurrencyOption {
  code: string;
  name: string;
  symbol: string;
  locale: string;
}

const usDollar: CurrencyOption = {
  code: "USD",
  name: "US Dollar",
  symbol: "$",
  locale: "en-US",
};

export const currencies: CurrencyOption[] = [
  usDollar,
  { code: "AUD", name: "Australian Dollar", symbol: "A$", locale: "en-AU" },
  { code: "NZD", name: "New Zealand Dollar", symbol: "NZ$", locale: "en-NZ" },
  { code: "EUR", name: "Euro", symbol: "€", locale: "de-DE" },
  { code: "GBP", name: "Pound Sterling", symbol: "£", locale: "en-GB" },
  { code: "CAD", name: "Canadian Dollar", symbol: "C$", locale: "en-CA" },
  { code: "SGD", name: "Singapore Dollar", symbol: "S$", locale: "en-SG" },
  { code: "HKD", name: "Hong Kong Dollar", symbol: "HK$", locale: "zh-HK" },
  { code: "JPY", name: "Japanese Yen", symbol: "¥", locale: "ja-JP" },
  { code: "CHF", name: "Swiss Franc", symbol: "CHF", locale: "de-CH" },
  { code: "SEK", name: "Swedish Krona", symbol: "kr", locale: "sv-SE" },
  { code: "NOK", name: "Norwegian Krone", symbol: "kr", locale: "nb-NO" },
  { code: "DKK", name: "Danish Krone", symbol: "kr", locale: "da-DK" },
  { code: "INR", name: "Indian Rupee", symbol: "₹", locale: "en-IN" },
  { code: "ZAR", name: "South African Rand", symbol: "R", locale: "en-ZA" },
  { code: "BRL", name: "Brazilian Real", symbol: "R$", locale: "pt-BR" },
  { code: "MXN", name: "Mexican Peso", symbol: "MX$", locale: "es-MX" },
];

export const defaultCurrency = "USD";

/** The currency record for a code, falling back to the default. */
export function getCurrency(code?: string | null): CurrencyOption {
  const found = currencies.find(
    (currency) => currency.code.toUpperCase() === (code ?? "").toUpperCase(),
  );
  return found ?? usDollar;
}

/** The symbol to show next to an amount in a given currency. */
export function currencySymbol(code?: string | null): string {
  return getCurrency(code).symbol;
}

/** The locale to format an amount in a given currency with. */
export function currencyLocale(code?: string | null): string {
  return getCurrency(code).locale;
}
