import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { issueAuthorizationCode, verifyAuthorizationCode, verifyPkce } from "../src/lib/oauth-code.ts";
import { sha256Hex, findTokenByHash } from "../src/lib/token-hash.ts";

const TEST_SIGNING_SECRET = "unit-test-signing-secret-0123456789"; // synthetic, 35 chars
process.env.MCP_OAUTH_SIGNING_SECRET = TEST_SIGNING_SECRET;

const TOKEN = "a1".repeat(32); // synthetic 64-hex token, not a real one
const TOKEN_HASH = sha256Hex(TOKEN);
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"; // RFC 7636 appendix B
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

function sign(payload: unknown): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", process.env.MCP_OAUTH_SIGNING_SECRET as string).update(data).digest("base64url");
  return `${data}.${sig}`;
}

test("sha256Hex matches a known vector", () => {
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("a code round-trips and carries only the token's hash", () => {
  const code = issueAuthorizationCode(CHALLENGE, REDIRECT, TOKEN_HASH);
  const payload = verifyAuthorizationCode(code, REDIRECT);
  assert.ok(payload);
  assert.equal(payload.tokenHash, TOKEN_HASH);
  assert.equal(payload.challenge, CHALLENGE);
  assert.ok(payload.exp > Math.floor(Date.now() / 1000));
});

test("the raw token cannot be read out of the code", () => {
  const code = issueAuthorizationCode(CHALLENGE, REDIRECT, TOKEN_HASH);
  const decoded = Buffer.from(code.split(".")[0], "base64url").toString("utf8");
  assert.ok(!decoded.includes(TOKEN), "raw token leaked into the code payload");
  assert.equal("token" in JSON.parse(decoded), false);
});

test("a code is bound to the redirect URI it was issued for", () => {
  const code = issueAuthorizationCode(CHALLENGE, REDIRECT, TOKEN_HASH);
  assert.equal(verifyAuthorizationCode(code, "https://evil.example/steal"), null);
});

test("a code expires after five minutes", () => {
  const code = issueAuthorizationCode(CHALLENGE, REDIRECT, TOKEN_HASH);
  const realNow = Date.now();
  const now = mock.method(Date, "now", () => realNow + 5 * 60 * 1000 + 2000);
  try {
    assert.equal(verifyAuthorizationCode(code, REDIRECT), null);
  } finally {
    now.mock.restore();
  }
});

test("tampered, forged and malformed codes are rejected", () => {
  const code = issueAuthorizationCode(CHALLENGE, REDIRECT, TOKEN_HASH);
  const [data, sig] = code.split(".");
  const flipped = (s: string) => (s[0] === "A" ? "B" : "A") + s.slice(1);
  for (const bad of [
    `${flipped(data)}.${sig}`,
    `${data}.${flipped(sig)}`,
    `${data}.`,
    `.${sig}`,
    "",
    ".",
    "a",
    "a.b",
  ]) {
    assert.equal(verifyAuthorizationCode(bad, REDIRECT), null, JSON.stringify(bad));
  }
});

test("a correctly signed code in the old format (raw token, no hash) is refused", () => {
  const legacy = sign({ challenge: CHALLENGE, redirectUri: REDIRECT, exp: Math.floor(Date.now() / 1000) + 60, token: TOKEN });
  assert.equal(verifyAuthorizationCode(legacy, REDIRECT), null);
});

test("a correctly signed code with wrongly typed fields is refused", () => {
  const exp = Math.floor(Date.now() / 1000) + 60;
  for (const payload of [
    { challenge: CHALLENGE, redirectUri: REDIRECT, exp: String(exp), tokenHash: TOKEN_HASH },
    { challenge: 1, redirectUri: REDIRECT, exp, tokenHash: TOKEN_HASH },
    { challenge: CHALLENGE, redirectUri: REDIRECT, exp, tokenHash: "not-a-hash" },
    null,
    [],
  ]) {
    assert.equal(verifyAuthorizationCode(sign(payload), REDIRECT), null, JSON.stringify(payload));
  }
});

test("PKCE S256: RFC 7636 vector passes, anything else fails", () => {
  assert.equal(verifyPkce(VERIFIER, CHALLENGE), true);
  assert.equal(verifyPkce(VERIFIER + "x", CHALLENGE), false);
  assert.equal(verifyPkce("", CHALLENGE), false);
  assert.equal(verifyPkce(VERIFIER, ""), false);
  assert.equal(verifyPkce(VERIFIER, CHALLENGE.slice(1)), false);
});

test("PKCE requires an RFC 7636 code_verifier: 43 to 128 unreserved characters", () => {
  const challengeFor = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
  const rejected: Array<[string, string]> = [
    ["42 characters", "a".repeat(42)],
    ["129 characters", "a".repeat(129)],
    ["contains a space", "a".repeat(42) + " "],
    ["contains a plus", "a".repeat(42) + "+"],
    ["contains a slash", "a".repeat(42) + "/"],
  ];
  // Each of these matches its own challenge, so only the format rule can reject it.
  for (const [label, verifier] of rejected) {
    assert.equal(verifyPkce(verifier, challengeFor(verifier)), false, label);
  }
  for (const verifier of ["a".repeat(43), "a".repeat(128), "A-._~".repeat(9)]) {
    assert.equal(verifyPkce(verifier, challengeFor(verifier)), true, verifier.length + " characters");
  }
});

test("a missing or weak signing secret is refused instead of used", () => {
  try {
    for (const weak of [undefined, "", "short", "x".repeat(31)]) {
      if (weak === undefined) delete process.env.MCP_OAUTH_SIGNING_SECRET;
      else process.env.MCP_OAUTH_SIGNING_SECRET = weak;
      assert.throws(() => issueAuthorizationCode(CHALLENGE, REDIRECT, TOKEN_HASH), /MCP_OAUTH_SIGNING_SECRET/, JSON.stringify(weak));
    }
    process.env.MCP_OAUTH_SIGNING_SECRET = "x".repeat(32);
    assert.doesNotThrow(() => issueAuthorizationCode(CHALLENGE, REDIRECT, TOKEN_HASH));
  } finally {
    process.env.MCP_OAUTH_SIGNING_SECRET = TEST_SIGNING_SECRET;
  }
});

test("findTokenByHash resolves the matching token and nothing else", () => {
  const other = "b2".repeat(32);
  assert.equal(findTokenByHash([other, TOKEN], TOKEN_HASH), TOKEN);
  assert.equal(findTokenByHash([other], TOKEN_HASH), null);
  assert.equal(findTokenByHash([], TOKEN_HASH), null);
  assert.equal(findTokenByHash([TOKEN], "not-a-hash"), null);
  assert.equal(findTokenByHash([TOKEN], ""), null);
});
