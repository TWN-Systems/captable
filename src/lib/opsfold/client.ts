import { env } from "@/env";
import type {
  OpsfoldCompany,
  OpsfoldFinanceState,
  OpsfoldListResponse,
  OpsfoldShare,
  OpsfoldStakeholder,
} from "./types";

/**
 * The client for opsfold — TWN's internal ops/MSP-portal engine, which owns the captable data.
 *
 * captable is an internal tool: the records it shows live in opsfold, and this client is how the
 * tool reads them. The wire contract is the one captable's own zod schemas declare, because
 * opsfold was built to serve the same shapes at `/api/captable/v1/...`.
 *
 * Membership is scoped by the `x-captable-member` header, exactly as opsfold expects: with the
 * header the reads are scoped to that company, without it the path `{companyId}` is used.
 */

const DEFAULT_API_PREFIX = "/api/captable/v1";
const DEFAULT_TIMEOUT_MS = 8000;

export class OpsfoldError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
  ) {
    super(message);
    this.name = "OpsfoldError";
  }
}

/** Whether an internal opsfold instance is configured for this deployment. */
export function isOpsfoldConfigured(): boolean {
  return Boolean(env.OPSFOLD_URL);
}

/** The company opsfold scopes this deployment to, if one is configured. */
export function opsfoldMemberId(): string | undefined {
  return env.OPSFOLD_MEMBER_ID || undefined;
}

/**
 * The company id to use in an opsfold path.
 *
 * captable's own company ids are its database's cuids; opsfold's are its own ids. When
 * OPSFOLD_COMPANY_ID is set it wins, otherwise the scoped member id is used, and only when
 * neither is set does the caller's own company id go on the wire.
 */
export function opsfoldCompanyId(companyId: string): string {
  return env.OPSFOLD_COMPANY_ID || opsfoldMemberId() || companyId;
}

function apiPrefix(): string {
  return (env.OPSFOLD_API_PREFIX || DEFAULT_API_PREFIX).replace(/\/$/, "");
}

function headers(): Record<string, string> {
  const out: Record<string, string> = { accept: "application/json" };
  const member = opsfoldMemberId();
  if (member) out["x-captable-member"] = member;
  if (env.OPSFOLD_TOKEN) out.authorization = `Bearer ${env.OPSFOLD_TOKEN}`;
  return out;
}

/**
 * Call opsfold. Returns `null` when opsfold is not configured or does not answer, so a tool
 * deployment without the internal stack keeps working against its own database.
 */
export async function opsfoldFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T | null> {
  if (!isOpsfoldConfigured()) return null;
  const url = `${env.OPSFOLD_URL!.replace(/\/$/, "")}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    env.OPSFOLD_TIMEOUT_MS || DEFAULT_TIMEOUT_MS,
  );
  try {
    const response = await fetch(url, {
      ...init,
      headers: { ...headers(), ...(init?.headers ?? {}) },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new OpsfoldError(
        `opsfold ${path} -> ${response.status} ${body.slice(0, 200)}`,
        response.status,
        path,
      );
    }
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof OpsfoldError) throw error;
    throw new OpsfoldError(
      `opsfold ${path} unreachable: ${(error as Error).message}`,
      0,
      path,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function getOpsfoldCompanies(): Promise<OpsfoldCompany[] | null> {
  try {
    return await opsfoldFetch<OpsfoldCompany[]>(`${apiPrefix()}/companies`);
  } catch {
    return null;
  }
}

export async function getOpsfoldCompany(
  id: string,
): Promise<OpsfoldCompany | null> {
  try {
    const response = await opsfoldFetch<{ data: OpsfoldCompany }>(
      `${apiPrefix()}/companies/${encodeURIComponent(opsfoldCompanyId(id))}`,
    );
    return response?.data ?? null;
  } catch {
    return null;
  }
}

export async function getOpsfoldStakeholders(
  companyId: string,
): Promise<OpsfoldListResponse<OpsfoldStakeholder> | null> {
  try {
    return await opsfoldFetch<OpsfoldListResponse<OpsfoldStakeholder>>(
      `${apiPrefix()}/${encodeURIComponent(opsfoldCompanyId(companyId))}/stakeholders`,
    );
  } catch {
    return null;
  }
}

export async function getOpsfoldShares(
  companyId: string,
): Promise<OpsfoldListResponse<OpsfoldShare> | null> {
  try {
    return await opsfoldFetch<OpsfoldListResponse<OpsfoldShare>>(
      `${apiPrefix()}/${encodeURIComponent(opsfoldCompanyId(companyId))}/shares`,
    );
  } catch {
    return null;
  }
}

/**
 * The company finance state opsfold owns: the equity valuation, the value per issued share and the
 * holder positions, all in Australian dollars.
 */
export async function getOpsfoldFinanceState(
  companyId: string,
): Promise<OpsfoldFinanceState | null> {
  try {
    return await opsfoldFetch<OpsfoldFinanceState>(
      `${apiPrefix()}/${encodeURIComponent(opsfoldCompanyId(companyId))}/finance/state`,
    );
  } catch {
    return null;
  }
}
