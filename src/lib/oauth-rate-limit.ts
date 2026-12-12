import { NextRequest, NextResponse } from "next/server";
import { createRequestLimiter, getClientKey } from "@/lib/request-rate-limit";

const WINDOW_MS = 60_000;
const MAX_TRACKED_CLIENTS = 5_000;

// Per instance and best effort (see request-rate-limit.ts). The password is a
// 256-bit token so guessing it is not realistic; this is about not being an
// open, unmetered endpoint. /authorize is the tightest since it takes the
// password; /token is looser because Claude also refreshes through it.
const limiters = {
  authorize: createRequestLimiter({ limit: 10, windowMs: WINDOW_MS, maxKeys: MAX_TRACKED_CLIENTS }),
  token: createRequestLimiter({ limit: 30, windowMs: WINDOW_MS, maxKeys: MAX_TRACKED_CLIENTS }),
  register: createRequestLimiter({ limit: 10, windowMs: WINDOW_MS, maxKeys: MAX_TRACKED_CLIENTS }),
} as const;

export type OAuthEndpoint = keyof typeof limiters;

// Returns the 429 response to send, or null when the request may proceed.
export function rateLimitOAuthRequest(req: NextRequest, endpoint: OAuthEndpoint): NextResponse | null {
  const result = limiters[endpoint].hit(getClientKey(req.headers));
  if (result.allowed) return null;
  return NextResponse.json(
    { error: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } }
  );
}
