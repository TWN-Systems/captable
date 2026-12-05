import "server-only";
import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { TRPCError } from "@trpc/server";
import type { FinanceReply } from "@/lib/business-finance/types";

export function financeConfigured() {
  return Boolean(process.env.CAPTABLE_FINANCE_BINARY && process.env.CAPTABLE_FINANCE_DATA_DIR);
}

/** Local Rust command boundary. No shell, no caller-selected executable/path, no Prisma money writes. */
export function requestFinance(companyId: string, actorId: string, command: "get" | "save" | "preview" | "list", plan?: unknown, revision?: number, scenarioId = "base"): Promise<FinanceReply> {
  const binary = process.env.CAPTABLE_FINANCE_BINARY;
  const directory = process.env.CAPTABLE_FINANCE_DATA_DIR;
  if (!binary || !directory || !isAbsolute(binary) || !isAbsolute(directory)) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Rust financial planning engine is not configured" });
  }
  return new Promise((resolve, reject) => {
    const child = execFile(binary, [], { encoding: "utf8", timeout: 8000, maxBuffer: 524288, env: { NODE_ENV: process.env.NODE_ENV, CAPTABLE_FINANCE_DATA_DIR: directory } }, (error, stdout) => {
      let reply: FinanceReply & { error?: string };
      try { reply = JSON.parse(stdout); }
      catch { reject(new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Financial planning engine unavailable" })); return; }
      if (reply.error) {
        reject(new TRPCError({ code: reply.error.startsWith("Revision conflict") ? "CONFLICT" : "BAD_REQUEST", message: reply.error }));
      } else if (error) {
        reject(new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Financial planning engine failed" }));
      } else resolve(reply);
    });
    child.stdin?.on("error", () => { /* execFile callback handles a failed process. */ });
    child.stdin?.end(JSON.stringify({ command, company_id: companyId, actor_id: actorId, scenario_id: scenarioId, expected_revision: revision ?? null, plan: plan ?? null }));
  });
}
