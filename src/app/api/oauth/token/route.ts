import { NextRequest, NextResponse } from "next/server";
import { verifyAuthorizationCode, verifyPkce } from "@/lib/oauth-code";
import { findMatchingToken, findTokenForHash } from "@/lib/mcp-auth";
import { readForm } from "@/lib/oauth-request";
import { rateLimitOAuthRequest } from "@/lib/oauth-rate-limit";

const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;

export async function POST(req: NextRequest) {
  const limited = rateLimitOAuthRequest(req, "token");
  if (limited) return limited;

  // O Claude envia application/x-www-form-urlencoded — qualquer outro
  // content type é um pedido mal formado (400), não um erro do servidor.
  const body = await readForm(req);
  if (!body) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  const grantType = body.get("grant_type")?.toString();

  if (grantType === "authorization_code") {
    const code = body.get("code")?.toString() ?? "";
    const redirectUri = body.get("redirect_uri")?.toString() ?? "";
    const codeVerifier = body.get("code_verifier")?.toString() ?? "";

    const payload = verifyAuthorizationCode(code, redirectUri);
    if (!payload) {
      return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
    }

    if (!verifyPkce(codeVerifier, payload.challenge)) {
      return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
    }

    // O código só traz o hash do token; o token em si só sai daqui, depois de
    // o PKCE ter provado que quem o pede é quem iniciou o fluxo. Falha se o
    // token entretanto já não estiver em MCP_AUTH_TOKENS.
    const token = findTokenForHash(payload.tokenHash);
    if (!token) {
      return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
    }

    return NextResponse.json({
      access_token: token,
      token_type: "Bearer",
      expires_in: THIRTY_DAYS_SECONDS,
      // Simplificação deliberada: reaproveitamos o mesmo valor como
      // refresh_token, já que cada portátil só tem um segredo próprio para
      // gerir. Não há rotação nem revogação por expiração — aceitável para
      // um serviço pessoal atrás de HTTPS; revogação manual passa por
      // digital_brain_private.mcp_tokens.revoked_at.
      refresh_token: token,
    });
  }

  if (grantType === "refresh_token") {
    const refreshToken = body.get("refresh_token")?.toString() ?? "";
    const matchedToken = findMatchingToken(refreshToken);
    if (!matchedToken) {
      return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
    }
    return NextResponse.json({
      access_token: matchedToken,
      token_type: "Bearer",
      expires_in: THIRTY_DAYS_SECONDS,
      refresh_token: matchedToken,
    });
  }

  return NextResponse.json(
    { error: "unsupported_grant_type" },
    { status: 400 }
  );
}
