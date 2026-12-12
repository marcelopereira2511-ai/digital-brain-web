import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateRateLimit, parseRateLimit } from "../src/lib/rate-limit-policy.ts";

test("allows requests up to and including the limit", () => {
  assert.deepEqual(evaluateRateLimit({ data: 1, error: null }, 30), { status: "allowed", count: 1 });
  assert.deepEqual(evaluateRateLimit({ data: 30, error: null }, 30), { status: "allowed", count: 30 });
});

test("limits requests above the limit", () => {
  assert.deepEqual(evaluateRateLimit({ data: 31, error: null }, 30), { status: "limited", count: 31 });
});

test("a token rejected by the database is unauthorized, not unavailable", () => {
  const result = evaluateRateLimit({ data: null, error: { code: "28000", message: "Invalid or revoked MCP token." } }, 30);
  assert.equal(result.status, "unauthorized");
});

test("any other database error fails closed as unavailable", () => {
  for (const code of ["42501", "PGRST202", "57014", undefined]) {
    const result = evaluateRateLimit({ data: null, error: { code, message: "boom" } }, 30);
    assert.equal(result.status, "unavailable");
  }
});

test("an unexpected payload fails closed instead of comparing null <= limit", () => {
  for (const data of [null, undefined, "5", 1.5, Number.NaN, {}]) {
    assert.equal(evaluateRateLimit({ data, error: null }, 30).status, "unavailable");
  }
});

test("parseRateLimit falls back to the default for empty, zero, negative or non-numeric values", () => {
  for (const raw of [undefined, "", "   ", "0", "-5", "abc", "1.5", "NaN"]) {
    assert.equal(parseRateLimit(raw), 30, `raw=${JSON.stringify(raw)}`);
  }
});

test("parseRateLimit accepts a positive integer", () => {
  assert.equal(parseRateLimit("60"), 60);
  assert.equal(parseRateLimit(" 5 "), 5);
});
