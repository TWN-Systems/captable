import { z } from "zod";
import { createTRPCRouter, withAccessControl } from "@/trpc/api/trpc";
import { financeConfigured, requestFinance } from "@/server/business-finance";

const financeProcedure = withAccessControl.meta({ policies: { company: { allow: ["update"] } } });
// Deliberately opaque money inputs: Rust validates the complete financial plan.
const scenarioInput = z.object({ plan: z.unknown(), expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict();

export const financeRouter = createTRPCRouter({
  overview: financeProcedure.query(async ({ ctx }) => ({
    available: financeConfigured(),
    data: financeConfigured() ? await requestFinance(ctx.membership.companyId, ctx.session.user.id, "get") : null,
  })),
  preview: financeProcedure.input(scenarioInput).mutation(({ ctx, input }) =>
    requestFinance(ctx.membership.companyId, ctx.session.user.id, "preview", input.plan)
  ),
  save: financeProcedure.input(scenarioInput).mutation(({ ctx, input }) =>
    requestFinance(ctx.membership.companyId, ctx.session.user.id, "save", input.plan, input.expectedRevision)
  ),
});
