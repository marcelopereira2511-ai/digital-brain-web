import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAuthTokens, readTokenFromHeaders } from "../src/lib/mcp-token.ts";

const TOKEN_A = "a1".repeat(32); // synthetic, not a real token
const TOKEN_B = "b2".repeat(32);

const headers = (entries: Record<string, string>) => ({ get: (name: string) => entries[name] ?? null });

test("parseAuthTokens returns every trimmed token", () => {
  assert.deepEqual(parseAuthTokens(`${TOKEN_A}, ${TOKEN_B} `), [TOKEN_A, TOKEN_B]);
  assert.deepEqual(parseAuthTokens(TOKEN_A), [TOKEN_A]);
});

test("parseAuthTokens refuses a missing or empty list", () => {
  for (const raw of [undefined, "", "   ", " , ,"]) {
    assert.throws(() => parseAuthTokens(raw), /MCP_AUTH_TOKENS/, JSON.stringify(raw));
  }
});

test("parseAuthTokens refuses weak or mangled tokens without echoing them", () => {
  const mangled = [
    "short",
    "A1".repeat(32), // upper-case hex
    "g1".repeat(32), // not hex
    "a1".repeat(31), // 62 chars
    `<${TOKEN_A}>`, // the wrapped placeholder that once ended up in the database
    `"${TOKEN_A}"`,
  ];
  for (const bad of mangled) {
    assert.throws(
      () => parseAuthTokens(`${TOKEN_A},${bad}`),
      (error: Error) => /entrada 2/.test(error.message) && !error.message.includes(bad),
      bad
    );
  }
});

test("readTokenFromHeaders reads a Bearer token, case-insensitively", () => {
  assert.equal(readTokenFromHeaders(headers({ authorization: `Bearer ${TOKEN_A}` })), TOKEN_A);
  assert.equal(readTokenFromHeaders(headers({ authorization: `bearer ${TOKEN_A}` })), TOKEN_A);
});

test("readTokenFromHeaders falls back to x-api-key, with Bearer taking precedence", () => {
  assert.equal(readTokenFromHeaders(headers({ "x-api-key": TOKEN_B })), TOKEN_B);
  assert.equal(readTokenFromHeaders(headers({ authorization: `Bearer ${TOKEN_A}`, "x-api-key": TOKEN_B })), TOKEN_A);
});

test("readTokenFromHeaders ignores other schemes and malformed Authorization values", () => {
  assert.equal(readTokenFromHeaders(headers({ authorization: `Basic ${TOKEN_A}` })), null);
  assert.equal(readTokenFromHeaders(headers({ authorization: "Bearer" })), null);
  assert.equal(readTokenFromHeaders(headers({ authorization: `Bearer  ${TOKEN_A}` })), null); // double space
  assert.equal(readTokenFromHeaders(headers({ authorization: "Bearer", "x-api-key": TOKEN_B })), TOKEN_B);
  assert.equal(readTokenFromHeaders(headers({})), null);
});
