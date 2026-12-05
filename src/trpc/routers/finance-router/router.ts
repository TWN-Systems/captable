import { z } from "zod";
import { createTRPCRouter, withAccessControl } from "@/trpc/api/trpc";
import { financeConfigured, requestFinance } from "@/server/business-finance";

const financeProcedure = withAccessControl.meta({ policies: { company: { allow: ["update"] } } });
// Deliberately opaque money inputs: Rust validates the complete financial plan.
const scenarioId = z.string().regex(/^[A-Za-z0-9_-]+$/).max(100).default("base");
const scenarioInput = z.object({ plan: z.unknown(), expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), scenarioId }).strict();

export const financeRouter = createTRPCRouter({
  overview: financeProcedure.input(z.object({ scenarioId }).strict().optional()).query(async ({ ctx, input }) => ({
    available: financeConfigured(),
    data: financeConfigured() ? await requestFinance(ctx.membership.companyId, ctx.session.user.id, "get", undefined, undefined, input?.scenarioId) : null,
  })),
  scenarios: financeProcedure.query(async ({ ctx }) => ({
    available: financeConfigured(),
    data: financeConfigured() ? await requestFinance(ctx.membership.companyId, ctx.session.user.id, "list") : null,
  })),
  preview: financeProcedure.input(scenarioInput).mutation(({ ctx, input }) =>
    requestFinance(ctx.membership.companyId, ctx.session.user.id, "preview", input.plan, undefined, input.scenarioId)
  ),
  save: financeProcedure.input(scenarioInput).mutation(({ ctx, input }) =>
    requestFinance(ctx.membership.companyId, ctx.session.user.id, "save", input.plan, input.expectedRevision, input.scenarioId)
  ),
});
