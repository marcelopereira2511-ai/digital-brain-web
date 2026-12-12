import type { NextRequest } from "next/server";
import crypto from "crypto";
import { findTokenByHash } from "@/lib/token-hash";
import { parseAuthTokens, readTokenFromHeaders } from "@/lib/mcp-token";

// Os tokens de MCP_AUTH_TOKENS (um por portátil). Falha se a lista estiver
// vazia ou se alguma entrada não for um token de 256 bits (ver parseAuthTokens).
function getValidTokens(): string[] {
  return parseAuthTokens(process.env.MCP_AUTH_TOKENS);
}

/**
 * Verifica se o pedido a /api/mcp está autenticado, aceitando qualquer
 * token de um conjunto de tokens válidos (um por portátil). O mesmo
 * conjunto vive também em digital_brain_private.mcp_tokens (guardado como
 * sha256), para que as funções RPC SECURITY DEFINER se verifiquem a si
 * próprias, independente desta camada -- esta função é só a primeira linha
 * de defesa (falha rápido, sem ir à base de dados).
 *
 * Aceita duas formas de chegar aqui:
 *
 * 1. static_headers (se o Custom Connector do Claude mostrar o campo
 *    de cabeçalho na interface): Authorization: Bearer <token>
 *
 * 2. OAuth (fallback, se esse campo não aparecer): o fluxo em
 *    app/api/oauth/* emite de volta o mesmo token que foi validado no
 *    ecrã de autorização (não um valor fixo -- ver findMatchingToken).
 */
export function isAuthorized(req: NextRequest): boolean {
  const token = extractToken(req);
  return token !== null && matchesAny(token, getValidTokens());
}

// O token bruto do pedido (Bearer ou x-api-key), sem validar -- usado
// pelas ferramentas MCP para o reencaminhar como p_token para as RPCs,
// que fazem a sua própria verificação independente.
export function extractToken(req: NextRequest): string | null {
  return readTokenFromHeaders(req.headers);
}

// Usado pelo fluxo OAuth para saber qual token específico foi validado,
// já que agora há mais do que um token possível -- devolve-se a si
// próprio como access_token/refresh_token, não um valor fixo.
export function findMatchingToken(candidate: string): string | null {
  const validTokens = getValidTokens();
  return validTokens.find((expected) => timingSafeEqual(candidate, expected)) ?? null;
}

// O código OAuth só transporta o sha256 do token (nunca o token); o endpoint
// /token usa isto para voltar ao token que foi validado. Devolve null se esse
// token já não estiver em MCP_AUTH_TOKENS (rodado/removido).
export function findTokenForHash(hash: string): string | null {
  return findTokenByHash(getValidTokens(), hash);
}

function matchesAny(candidate: string, validTokens: string[]): boolean {
  return validTokens.some((expected) => timingSafeEqual(candidate, expected));
}

function timingSafeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
