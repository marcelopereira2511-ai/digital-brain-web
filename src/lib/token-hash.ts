import { createHash, timingSafeEqual } from "node:crypto";

const SHA256_HEX = /^[0-9a-f]{64}$/;

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function isSha256Hex(value: unknown): value is string {
  return typeof value === "string" && SHA256_HEX.test(value);
}

// Resolves the raw token a hash was derived from, without ever putting the raw
// token in a value that leaves the server (e.g. an OAuth authorization code).
export function findTokenByHash(tokens: readonly string[], hash: string): string | null {
  if (!isSha256Hex(hash)) return null;
  const wanted = Buffer.from(hash, "hex");
  return tokens.find((token) => timingSafeEqual(Buffer.from(sha256Hex(token), "hex"), wanted)) ?? null;
}
