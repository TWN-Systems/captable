import { createTRPCRouter, withAuth } from "@/trpc/api/trpc";
import {
  getOpsfoldCompanies,
  getOpsfoldFinanceState,
  getOpsfoldStakeholders,
  isOpsfoldConfigured,
  opsfoldMemberId,
} from "@/lib/opsfold/client";

/**
 * The internal data routes.
 *
 * captable is an internal tool: the records it shows come from TWN's own stack. opsfold (the
 * ops/MSP-portal engine) owns the cap-table data and the company finance state, and this router
 * reads them. When no opsfold instance is configured, every route answers with `null` and the tool
 * simply shows what it has locally — the internal data is additive, never a hard dependency.
 */
export const internalRouter = createTRPCRouter({
  /** Whether this deployment points at an internal opsfold instance. */
  status: withAuth.query(async () => ({
    configured: isOpsfoldConfigured(),
    memberId: opsfoldMemberId() ?? null,
  })),

  /** The companies opsfold holds. */
  companies: withAuth.query(async () => {
    const companies = await getOpsfoldCompanies();
    return companies
      ? { data: companies, source: "opsfold" as const }
      : { data: null, source: "none" as const };
  }),

  /**
   * The company finance state: the equity valuation, the value per issued share and the holder
   * positions, in the currency opsfold reports them in (AUD for TWN Group).
   */
  financeState: withAuth.query(async ({ ctx }) => {
    const state = await getOpsfoldFinanceState(ctx.session.user.companyId);
    return state ? { data: state, source: "opsfold" as const } : { data: null, source: "none" as const };
  }),

  /** The stakeholders opsfold holds for this company. */
  stakeholders: withAuth.query(async ({ ctx }) => {
    const stakeholders = await getOpsfoldStakeholders(ctx.session.user.companyId);
    return stakeholders
      ? { data: stakeholders.data, meta: stakeholders.meta, source: "opsfold" as const }
      : { data: null, meta: null, source: "none" as const };
  }),
});
