// In-memory fixed-window limiter keyed by client, for the unauthenticated OAuth
// endpoints. Import-free so it can be unit-tested with `node --test`.
//
// Best effort by design: on serverless every instance has its own counters, so
// this dampens a burst against one instance but is not a global guarantee. The
// robust layer is a platform rate-limit rule (e.g. Vercel Firewall).

const MAX_KEY_LENGTH = 64;

export interface LimiterOptions {
  limit: number;
  windowMs: number;
  maxKeys: number;
}

interface LimiterResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface RequestLimiter {
  hit(key: string, now?: number): LimiterResult;
  size(): number;
}

interface Window {
  readonly count: number;
  readonly resetAt: number;
}

// Keeps memory bounded when an attacker rotates keys: drop expired windows
// first, then the oldest live ones.
function makeRoom(windows: Map<string, Window>, maxKeys: number, now: number): void {
  if (windows.size < maxKeys) return;
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key);
  }
  for (const key of windows.keys()) {
    if (windows.size < maxKeys) break;
    windows.delete(key);
  }
}

export function createRequestLimiter({ limit, windowMs, maxKeys }: LimiterOptions): RequestLimiter {
  const windows = new Map<string, Window>();

  return {
    hit(key, now = Date.now()) {
      const current = windows.get(key);
      const active = current && current.resetAt > now ? current : null;

      if (!active) {
        windows.delete(key); // re-insert at the end so eviction order stays oldest-first
        makeRoom(windows, maxKeys, now);
      }

      const next: Window = { count: (active?.count ?? 0) + 1, resetAt: active?.resetAt ?? now + windowMs };
      windows.set(key, next);

      const allowed = next.count <= limit;
      return {
        allowed,
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((next.resetAt - now) / 1000)),
      };
    },
    size: () => windows.size,
  };
}

// Vercel sets these headers itself and does not forward client-supplied
// values, so on Vercel they identify the caller. Anywhere else (`next start`
// behind a tunnel or reverse proxy) a client can send them, and trusting them
// would give every request its own bucket and switch the limiter off; there all
// requests share one bucket instead.
export function getClientKey(
  headers: { get(name: string): string | null },
  trustPlatformHeaders: boolean = Boolean(process.env.VERCEL)
): string {
  if (!trustPlatformHeaders) return "unknown";

  const first = (value: string | null) => value?.split(",")[0]?.trim() ?? "";
  const key =
    first(headers.get("x-vercel-forwarded-for")) ||
    first(headers.get("x-real-ip")) ||
    first(headers.get("x-forwarded-for")) ||
    "unknown";
  return key.slice(0, MAX_KEY_LENGTH);
}
