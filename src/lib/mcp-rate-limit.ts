import { createMcpSupabaseClient } from "@/lib/supabase/mcp";
import {
  evaluateRateLimit,
  parseRateLimit,
  type RateLimitResult,
} from "@/lib/rate-limit-policy";

const RATE_LIMIT_PER_MINUTE = parseRateLimit(process.env.MCP_RATE_LIMIT_PER_MINUTE);

// Per-minute request counter for /api/mcp. The RPC verifies the token against
// digital_brain_private.mcp_tokens before counting, so only token holders can
// move the counter. Fails closed: an RPC error or an unexpected payload never
// results in "allowed" (see evaluateRateLimit).
export async function checkRateLimit(token: string): Promise<RateLimitResult> {
  try {
    const { data, error } = await createMcpSupabaseClient().rpc("increment_mcp_rate_limit", {
      p_token: token,
    });

    const result = evaluateRateLimit({ data, error }, RATE_LIMIT_PER_MINUTE);
    if (result.status === "unavailable") {
      console.error("Rate limiter unavailable:", error?.code ?? "unexpected payload", error?.message ?? "");
    }
    return result;
  } catch (err) {
    console.error("Rate limiter failed:", err instanceof Error ? err.message : "unknown error");
    return { status: "unavailable", count: 0 };
  }
}
