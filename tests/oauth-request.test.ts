import { test } from "node:test";
import assert from "node:assert/strict";
import {
  escapeHtml,
  isAllowedRedirectUri,
  isValidCodeChallenge,
  isSupportedCodeChallengeMethod,
  isValidState,
  parseExtraRedirectUris,
  readForm,
} from "../src/lib/oauth-request.ts";

const CHALLENGE_43 = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

test("escapeHtml neutralises every character that can break out of an attribute or tag", () => {
  const out = escapeHtml(`"><script>alert(1)</script> ' & <b>`);
  assert.ok(!/[<>"']/.test(out), out);
  assert.equal(escapeHtml(`a&b`), "a&amp;b");
});

test("accepts Claude's callback URLs and loopback callbacks on any port", () => {
  for (const uri of [
    "https://claude.ai/api/mcp/auth_callback",
    "https://claude.com/api/mcp/auth_callback",
    "http://localhost:6274/callback",
    "http://127.0.0.1:53123/callback",
    "http://[::1]:5000/callback",
  ]) {
    assert.equal(isAllowedRedirectUri(uri), true, uri);
  }
});

test("rejects attacker-controlled and look-alike redirect URIs", () => {
  for (const uri of [
    "https://evil.example/steal",
    "https://claude.ai.evil.example/api/mcp/auth_callback",
    "https://evil.example/https://claude.ai/api/mcp/auth_callback",
    "https://claude.ai/api/mcp/auth_callback?next=https://evil.example",
    "https://claude.ai/api/mcp/auth_callback#frag",
    "https://user:pw@claude.ai/api/mcp/auth_callback",
    "http://claude.ai/api/mcp/auth_callback",
    "https://claude.ai/api/mcp/other",
    "https://claude.ai/api/mcp/auth_callback/../other",
    "https://localhost/callback",
    "http://localhost.evil.example/callback",
    "http://user@localhost:6274/callback",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "//claude.ai/api/mcp/auth_callback",
    "not a url",
    "",
  ]) {
    assert.equal(isAllowedRedirectUri(uri), false, JSON.stringify(uri));
  }
});

test("extra redirect URIs from configuration are matched exactly", () => {
  const extra = parseExtraRedirectUris(" https://example.com/cb , ,https://other.example/cb ");
  assert.deepEqual(extra, ["https://example.com/cb", "https://other.example/cb"]);
  assert.equal(isAllowedRedirectUri("https://example.com/cb", extra), true);
  assert.equal(isAllowedRedirectUri("https://example.com/cb2", extra), false);
  assert.equal(isAllowedRedirectUri("https://example.com/cb?x=1", extra), false);
  assert.deepEqual(parseExtraRedirectUris(undefined), []);
  assert.deepEqual(parseExtraRedirectUris(""), []);
});

test("code_challenge must be a 43-character base64url S256 challenge", () => {
  assert.equal(isValidCodeChallenge(CHALLENGE_43), true);
  for (const bad of ["", CHALLENGE_43.slice(1), CHALLENGE_43 + "a", CHALLENGE_43.replace("-", "+"), CHALLENGE_43.slice(1) + "=", `"><script>`]) {
    assert.equal(isValidCodeChallenge(bad), false, JSON.stringify(bad));
  }
});

test("only S256 is accepted as code_challenge_method, and leaving it out is allowed", () => {
  assert.equal(isSupportedCodeChallengeMethod(null), true);
  assert.equal(isSupportedCodeChallengeMethod("S256"), true);
  for (const bad of ["plain", "s256", "S512", "", "S256 "]) {
    assert.equal(isSupportedCodeChallengeMethod(bad), false, JSON.stringify(bad));
  }
});

test("state is optional, bounded and free of control characters", () => {
  assert.equal(isValidState(""), true);
  assert.equal(isValidState("abc123-_."), true);
  assert.equal(isValidState("x".repeat(512)), true);
  assert.equal(isValidState("x".repeat(513)), false);
  assert.equal(isValidState("a\r\nSet-Cookie: x=1"), false);
  assert.equal(isValidState("a" + String.fromCharCode(0) + "b"), false);
  assert.equal(isValidState("a" + String.fromCharCode(0x7f) + "b"), false);
  assert.equal(isValidState("a b"), true);
});

test("readForm returns the parsed form, or null instead of throwing on a wrong content type", async () => {
  const form = new FormData();
  form.set("token", "x");
  assert.equal(await readForm({ formData: async () => form }), form);
  const wrongContentType = async () => {
    throw new TypeError('Content-Type was not one of "multipart/form-data" or "application/x-www-form-urlencoded".');
  };
  assert.equal(await readForm({ formData: wrongContentType }), null);
});
