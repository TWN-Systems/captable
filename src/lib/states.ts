const states = [
  {
    name: "Alabama",
    abbreviation: "AL",
  },
  {
    name: "Alaska",
    abbreviation: "AK",
  },
  {
    name: "American Samoa",
    abbreviation: "AS",
  },
  {
    name: "Arizona",
    abbreviation: "AZ",
  },
  {
    name: "Arkansas",
    abbreviation: "AR",
  },
  {
    name: "California",
    abbreviation: "CA",
  },
  {
    name: "Colorado",
    abbreviation: "CO",
  },
  {
    name: "Connecticut",
    abbreviation: "CT",
  },
  {
    name: "Delaware",
    abbreviation: "DE",
  },
  {
    name: "District Of Columbia",
    abbreviation: "DC",
  },
  {
    name: "Federated States Of Micronesia",
    abbreviation: "FM",
  },
  {
    name: "Florida",
    abbreviation: "FL",
  },
  {
    name: "Georgia",
    abbreviation: "GA",
  },
  {
    name: "Guam",
    abbreviation: "GU",
  },
  {
    name: "Hawaii",
    abbreviation: "HI",
  },
  {
    name: "Idaho",
    abbreviation: "ID",
  },
  {
    name: "Illinois",
    abbreviation: "IL",
  },
  {
    name: "Indiana",
    abbreviation: "IN",
  },
  {
    name: "Iowa",
    abbreviation: "IA",
  },
  {
    name: "Kansas",
    abbreviation: "KS",
  },
  {
    name: "Kentucky",
    abbreviation: "KY",
  },
  {
    name: "Louisiana",
    abbreviation: "LA",
  },
  {
    name: "Maine",
    abbreviation: "ME",
  },
  {
    name: "Marshall Islands",
    abbreviation: "MH",
  },
  {
    name: "Maryland",
    abbreviation: "MD",
  },
  {
    name: "Massachusetts",
    abbreviation: "MA",
  },
  {
    name: "Michigan",
    abbreviation: "MI",
  },
  {
    name: "Minnesota",
    abbreviation: "MN",
  },
  {
    name: "Mississippi",
    abbreviation: "MS",
  },
  {
    name: "Missouri",
    abbreviation: "MO",
  },
  {
    name: "Montana",
    abbreviation: "MT",
  },
  {
    name: "Nebraska",
    abbreviation: "NE",
  },
  {
    name: "Nevada",
    abbreviation: "NV",
  },
  {
    name: "New Hampshire",
    abbreviation: "NH",
  },
  {
    name: "New Jersey",
    abbreviation: "NJ",
  },
  {
    name: "New Mexico",
    abbreviation: "NM",
  },
  {
    name: "New York",
    abbreviation: "NY",
  },
  {
    name: "North Carolina",
    abbreviation: "NC",
  },
  {
    name: "North Dakota",
    abbreviation: "ND",
  },
  {
    name: "Northern Mariana Islands",
    abbreviation: "MP",
  },
  {
    name: "Ohio",
    abbreviation: "OH",
  },
  {
    name: "Oklahoma",
    abbreviation: "OK",
  },
  {
    name: "Oregon",
    abbreviation: "OR",
  },
  {
    name: "Palau",
    abbreviation: "PW",
  },
  {
    name: "Pennsylvania",
    abbreviation: "PA",
  },
  {
    name: "Puerto Rico",
    abbreviation: "PR",
  },
  {
    name: "Rhode Island",
    abbreviation: "RI",
  },
  {
    name: "South Carolina",
    abbreviation: "SC",
  },
  {
    name: "South Dakota",
    abbreviation: "SD",
  },
  {
    name: "Tennessee",
    abbreviation: "TN",
  },
  {
    name: "Texas",
    abbreviation: "TX",
  },
  {
    name: "Utah",
    abbreviation: "UT",
  },
  {
    name: "Vermont",
    abbreviation: "VT",
  },
  {
    name: "Virgin Islands",
    abbreviation: "VI",
  },
  {
    name: "Virginia",
    abbreviation: "VA",
  },
  {
    name: "Washington",
    abbreviation: "WA",
  },
  {
    name: "West Virginia",
    abbreviation: "WV",
  },
  {
    name: "Wisconsin",
    abbreviation: "WI",
  },
  {
    name: "Wyoming",
    abbreviation: "WY",
  },
];

export interface Region {
  name: string;
  abbreviation: string;
}

/**
 * Australian states, territories and other Australian regions.
 *
 * Source: the Australian Bureau of Statistics Australian Statistical Geography Standard (ASGS),
 * "States, territories and other Australian regions" — the 8 states and territories, with the
 * abbreviations the Australian Business Register uses for an entity's main business location
 * (for example "NSW 2000").
 */
export const statesAustralia: Region[] = [
  // States
  { name: "New South Wales", abbreviation: "NSW" },
  { name: "Victoria", abbreviation: "VIC" },
  { name: "Queensland", abbreviation: "QLD" },
  { name: "South Australia", abbreviation: "SA" },
  { name: "Western Australia", abbreviation: "WA" },
  { name: "Tasmania", abbreviation: "TAS" },
  // Territories
  { name: "Northern Territory", abbreviation: "NT" },
  { name: "Australian Capital Territory", abbreviation: "ACT" },
  // Other Australian regions
  { name: "Norfolk Island", abbreviation: "NF" },
  { name: "Christmas Island", abbreviation: "CX" },
  { name: "Cocos (Keeling) Islands", abbreviation: "CC" },
  { name: "Australian Antarctic Territory", abbreviation: "AQ" },
  { name: "Coral Sea Islands", abbreviation: "CS" },
  { name: "Ashmore and Cartier Islands", abbreviation: "AS" },
  { name: "Heard Island and McDonald Islands", abbreviation: "HM" },
  { name: "Australian External Territories", abbreviation: "XT" },
];

/**
 * The regions to offer for a given country.
 *
 * The United States keeps its own list; Australia gets the states and territories above. Every other
 * country keeps free text, because there is no single list of first-level regions for all of them
 * and inventing one would be worse than letting the user type it.
 */
export function getStates(countryCode?: string | null): Region[] {
  return (countryCode ?? "").toUpperCase() === "AU" ? statesAustralia : states;
}

/**
 * The canonical name for a stored region value.
 *
 * Existing records hold whatever was entered — an abbreviation ("NY"), a full name ("Tasmania"),
 * or free text for a country we have no list for. This resolves a stored value to the name we
 * display, so a dropdown shows the right row instead of an empty placeholder.
 */
export function regionName(value: string, countryCode?: string | null): string {
  if (!value) return "";
  const regions = getStates(countryCode);
  const found = regions.find(
    (region) => region.name === value || region.abbreviation === value,
  );
  return found?.name ?? value;
}

/** Whether the country has a list of regions we can offer as a dropdown. */
export function hasStateList(countryCode?: string | null): boolean {
  const code = (countryCode ?? "").toUpperCase();
  return code === "AU" || code === "US" || code === "";
}

/** The label for the region field, which is not called "State" everywhere. */
export function getStateLabel(countryCode?: string | null): string {
  switch ((countryCode ?? "").toUpperCase()) {
    case "AU":
      return "State or territory";
    case "GB":
    case "IE":
      return "County";
    case "CA":
      return "Province";
    default:
      return "State";
  }
}

/** The label for the postal code field, which is not called "Postal code" everywhere. */
export function getPostalCodeLabel(countryCode?: string | null): string {
  switch ((countryCode ?? "").toUpperCase()) {
    case "AU":
    case "GB":
    case "IE":
    case "NZ":
      return "Postcode";
    default:
      return "Postal code";
  }
}

export default states;
