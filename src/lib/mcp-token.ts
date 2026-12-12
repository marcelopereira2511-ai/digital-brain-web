// Parsing of the static MCP bearer tokens and extraction of the one a request
// presents. Import-free so it can be unit-tested with `node --test`.

const TOKEN_PATTERN = /^[0-9a-f]{64}$/; // openssl rand -hex 32: 256 bits

// MCP_AUTH_TOKENS: comma-separated, one token per device. Every entry must be a
// full-strength token (same rule the database enforces in add_mcp_token), so a
// weak or mangled value is a startup-time configuration error instead of a
// credential that quietly guards the whole API. Error messages never include
// the offending value.
export function parseAuthTokens(raw: string | undefined): string[] {
  const tokens = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    throw new Error("MCP_AUTH_TOKENS não está definido nas variáveis de ambiente.");
  }

  const invalid = tokens.findIndex((token) => !TOKEN_PATTERN.test(token));
  if (invalid !== -1) {
    throw new Error(
      `MCP_AUTH_TOKENS: a entrada ${invalid + 1} tem de ter exactamente 64 caracteres hexadecimais em minúsculas (openssl rand -hex 32), sem aspas nem parênteses.`
    );
  }

  return tokens;
}

// Bearer token first, then x-api-key. Returns the raw value without validating
// it: callers compare it against the configured tokens themselves.
export function readTokenFromHeaders(headers: { get(name: string): string | null }): string | null {
  const authHeader = headers.get("authorization") ?? "";
  const [scheme, token] = authHeader.split(" ");
  if (scheme?.toLowerCase() === "bearer" && token) {
    return token;
  }

  return headers.get("x-api-key") ?? null;
}
