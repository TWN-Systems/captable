/**
 * The opsfold captable surface — the internal system of record for cap-table data.
 *
 * These types mirror the Rust structs in opsfold `src/captable.rs` (the `Company`, `Stakeholder`,
 * `Share` and `FinanceState` models and the JSON the routes emit). The wire field names are the
 * captable zod schemas' names, because opsfold was built to keep the same contract the TypeScript
 * original served — so a frontend pointed at `/api/v1/...` keeps working once repointed.
 *
 * opsfold owns the data. captable is the tool that shows it.
 */

export interface OpsfoldCompany {
  id: string;
  name: string;
  logo: string | null;
  website: string | null;
  incorporationType: string;
  incorporationDate: string;
  incorporationState: string;
  incorporationCountry: string;
  streetAddress: string;
  city: string;
  state: string;
  zipcode: string;
  country: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpsfoldStakeholder {
  id: string;
  name: string;
  email: string;
  institutionName: string | null;
  stakeholderType: string;
  currentRelationship: string;
  taxId: string | null;
  streetAddress: string | null;
  city: string | null;
  state: string | null;
  zipcode: string | null;
  country: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpsfoldShare {
  id: string;
  status: string;
  certificateId: string;
  quantity: number;
  pricePerShare: string;
  capitalContribution: string;
  ipContribution: string;
  debtCancelled: string;
  otherContributions: string;
  cliffYears: number;
  vestingYears: number;
  companyLegends: string[];
  issueDate: string;
  rule144Date: string;
  vestingStartDate: string;
  boardApprovalDate: string;
  stakeholderId: string;
  companyId: string;
  shareClassId: string;
  createdAt: string;
  updatedAt: string;
}

/** The list envelope opsfold emits for the paginated routes. */
export interface OpsfoldListMeta {
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  startCursor: string | null;
  endCursor: string | null;
}

export interface OpsfoldListResponse<T> {
  data: T[];
  meta: OpsfoldListMeta;
}

/** One holder's position, as opsfold derives it from the share rows. */
export interface OpsfoldPosition {
  holder: string;
  shares: number;
  ownershipPercent: number;
  impliedValueAud: number;
}

export interface OpsfoldDilutionScenario {
  newHolder: string;
  newShares: number;
  postIssueShares: number;
  positions: OpsfoldPosition[];
}

/**
 * The company-level finance facts opsfold owns (`captable_finance_state`).
 *
 * Money stays decimal text on the wire, and the company-level figures are in Australian dollars
 * because that is the currency TWN Group reports in.
 */
export interface OpsfoldFinanceState {
  companyId: string;
  companyName: string;
  currency: string;
  stateStatus: string;
  valuationBasis: string;
  portfolioAssets: string;
  linkedModels: string;
  issuedShares: number;
  currentEquityValuationAud: number;
  valuePerIssuedShareAud: number;
  positions: OpsfoldPosition[];
  dilutionScenario: OpsfoldDilutionScenario | null;
}
