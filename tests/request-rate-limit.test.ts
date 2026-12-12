import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequestLimiter, getClientKey } from "../src/lib/request-rate-limit.ts";

const OPTIONS = { limit: 3, windowMs: 60_000, maxKeys: 100 };

test("allows up to the limit within a window, then blocks with a Retry-After", () => {
  const limiter = createRequestLimiter(OPTIONS);
  for (let i = 0; i < 3; i++) assert.equal(limiter.hit("1.2.3.4", 1000).allowed, true);
  const blocked = limiter.hit("1.2.3.4", 1000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1 && blocked.retryAfterSeconds <= 60);
});

test("a new window starts once the previous one has elapsed", () => {
  const limiter = createRequestLimiter(OPTIONS);
  for (let i = 0; i < 4; i++) limiter.hit("1.2.3.4", 1000);
  assert.equal(limiter.hit("1.2.3.4", 1000 + 59_999).allowed, false);
  assert.equal(limiter.hit("1.2.3.4", 1000 + 60_000).allowed, true);
});

test("keys are limited independently", () => {
  const limiter = createRequestLimiter(OPTIONS);
  for (let i = 0; i < 4; i++) limiter.hit("1.2.3.4", 1000);
  assert.equal(limiter.hit("1.2.3.4", 1000).allowed, false);
  assert.equal(limiter.hit("5.6.7.8", 1000).allowed, true);
});

test("memory stays bounded when many distinct keys arrive", () => {
  const limiter = createRequestLimiter({ limit: 3, windowMs: 60_000, maxKeys: 5 });
  for (let i = 0; i < 50; i++) limiter.hit(`10.0.0.${i}`, 1000);
  assert.ok(limiter.size() <= 5, `size=${limiter.size()}`);
});

test("expired windows are dropped before live ones are evicted", () => {
  const limiter = createRequestLimiter({ limit: 3, windowMs: 1000, maxKeys: 3 });
  limiter.hit("a", 0);
  limiter.hit("b", 0);
  limiter.hit("live", 5000); // count 1
  assert.equal(limiter.size(), 3);
  limiter.hit("new", 5500); // full: "a" and "b" have expired and go, "live" must stay
  assert.equal(limiter.size(), 2);
  // "live" kept its count of 1, so exactly two more hits fit under the limit of 3.
  // Had it been evicted and restarted, the third of these would still be allowed.
  assert.equal(limiter.hit("live", 5500).allowed, true);
  assert.equal(limiter.hit("live", 5500).allowed, true);
  assert.equal(limiter.hit("live", 5500).allowed, false);
});

const headers = (entries: Record<string, string>) => ({ get: (name: string) => entries[name] ?? null });

test("on Vercel the client key prefers the platform-set headers over an x-forwarded-for chain", () => {
  assert.equal(getClientKey(headers({ "x-vercel-forwarded-for": "9.9.9.9", "x-forwarded-for": "1.1.1.1, 2.2.2.2" }), true), "9.9.9.9");
  assert.equal(getClientKey(headers({ "x-real-ip": "8.8.8.8", "x-forwarded-for": "1.1.1.1" }), true), "8.8.8.8");
  assert.equal(getClientKey(headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" }), true), "1.1.1.1");
});

test("on Vercel the client key falls back to a shared bucket and is length-bounded", () => {
  assert.equal(getClientKey(headers({}), true), "unknown");
  assert.equal(getClientKey(headers({ "x-forwarded-for": "x".repeat(500) }), true).length, 64);
});

test("off Vercel a client cannot pick its own bucket by sending forwarding headers", () => {
  const forged = headers({ "x-vercel-forwarded-for": "6.6.6.6", "x-real-ip": "7.7.7.7", "x-forwarded-for": "8.8.8.8" });
  assert.equal(getClientKey(forged, false), "unknown");
  assert.equal(getClientKey(headers({}), false), "unknown");
});

test("the trust default follows the VERCEL environment variable", () => {
  const original = process.env.VERCEL;
  try {
    delete process.env.VERCEL;
    assert.equal(getClientKey(headers({ "x-real-ip": "8.8.8.8" })), "unknown");
    process.env.VERCEL = "1";
    assert.equal(getClientKey(headers({ "x-real-ip": "8.8.8.8" })), "8.8.8.8");
  } finally {
    if (original === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = original;
  }
});
