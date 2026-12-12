// Validation for the untrusted parameters of /api/oauth/authorize and
// /api/oauth/register. Import-free so it can be unit-tested with `node --test`.

// Where the Claude connector's OAuth flow is allowed to return the user (and
// the authorization code) to. Anything else is refused, never redirected to.
const CLAUDE_CALLBACKS: ReadonlySet<string> = new Set([
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
]);

// Native/CLI clients (e.g. Claude Code) use a loopback callback on a random
// port (RFC 8252 section 7.3), so only host and scheme are pinned.
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

const MAX_STATE_LENGTH = 512;
const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/; // base64url(SHA-256), no padding

const ASCII_CONTROL_LIMIT = 0x20;
const ASCII_DELETE = 0x7f;

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

// A code-point check instead of a regex with control-character escapes, which
// some editors and tools turn into raw bytes that make git treat the file as
// binary.
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < ASCII_CONTROL_LIMIT || code === ASCII_DELETE) return true;
  }
  return false;
}

// MCP_OAUTH_EXTRA_REDIRECT_URIS: comma-separated exact URLs to allow in
// addition to the built-in list, for when a connector reports a rejected URI.
export function parseExtraRedirectUris(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function normalise(uri: string): string | null {
  try {
    return new URL(uri).href;
  } catch {
    return null;
  }
}

export function isAllowedRedirectUri(
  candidate: string,
  extra: readonly string[] = parseExtraRedirectUris(process.env.MCP_OAUTH_EXTRA_REDIRECT_URIS)
): boolean {
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return false;
  }

  // No credentials, query or fragment: allowed callbacks are matched exactly,
  // so a look-alike such as "...auth_callback?next=https://evil" cannot pass.
  if (url.username || url.password || url.search || url.hash) return false;

  // Compare the parsed form, so "/../" segments and host casing cannot slip
  // past the exact match.
  if (CLAUDE_CALLBACKS.has(url.href)) return true;
  if (extra.some((entry) => normalise(entry) === url.href)) return true;

  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

export function isValidCodeChallenge(value: string): boolean {
  return CODE_CHALLENGE_PATTERN.test(value);
}

// Only S256 is implemented (and advertised in /.well-known). A client that asks
// for another method, notably "plain", is refused up front instead of failing
// later at /token with a confusing invalid_grant. Leaving it out is tolerated:
// the challenge is always treated as S256.
export function isSupportedCodeChallengeMethod(value: string | null): boolean {
  return value === null || value === "S256";
}

export function isValidState(value: string): boolean {
  return value.length <= MAX_STATE_LENGTH && !hasControlCharacter(value);
}

// Request.formData() throws a TypeError for any content type other than
// form-urlencoded/multipart; a malformed request must be a 400, not a 500.
export async function readForm(request: { formData(): Promise<FormData> }): Promise<FormData | null> {
  try {
    return await request.formData();
  } catch {
    return null;
  }
}
