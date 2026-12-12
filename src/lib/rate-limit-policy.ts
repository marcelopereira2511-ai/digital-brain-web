// Pure decision logic for the /api/mcp rate limiter, kept free of imports so
// it can be unit-tested with `node --test` (see tests/rate-limit-policy.test.ts).

const DEFAULT_RATE_LIMIT_PER_MINUTE = 30;

// SQLSTATE raised by digital_brain_private.mcp_authorize for an unknown or
// revoked token (ERRCODE '28000'); PostgREST surfaces it as error.code.
const INVALID_TOKEN_SQLSTATE = "28000";

type RateLimitStatus = "allowed" | "limited" | "unauthorized" | "unavailable";

export interface RateLimitResult {
  status: RateLimitStatus;
  count: number;
}

export interface RateLimitRpcResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

// A missing/blank/zero env value falls back to the default instead of
// becoming a limit of 0 (Number("") === 0 would block every request).
export function parseRateLimit(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value || !/^\d+$/.test(value)) return DEFAULT_RATE_LIMIT_PER_MINUTE;
  const parsed = Number(value);
  return parsed > 0 ? parsed : DEFAULT_RATE_LIMIT_PER_MINUTE;
}

// Fails closed: anything other than a clean integer counter is "unavailable",
// never "allowed".
export function evaluateRateLimit(result: RateLimitRpcResult, limit: number): RateLimitResult {
  if (result.error) {
    const status = result.error.code === INVALID_TOKEN_SQLSTATE ? "unauthorized" : "unavailable";
    return { status, count: 0 };
  }
  if (typeof result.data !== "number" || !Number.isInteger(result.data)) {
    return { status: "unavailable", count: 0 };
  }
  return { status: result.data <= limit ? "allowed" : "limited", count: result.data };
}
