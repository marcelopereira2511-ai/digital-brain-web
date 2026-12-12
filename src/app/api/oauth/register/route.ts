import { NextRequest, NextResponse } from "next/server";
import { isAllowedRedirectUri } from "@/lib/oauth-request";
import { rateLimitOAuthRequest } from "@/lib/oauth-rate-limit";

// DCR (RFC 7591) simplificado: não há vários "clientes" a gerir — és só
// tu — por isso devolvemos sempre o mesmo client_id fixo. O registo não é
// guardado, por isso a defesa real está em /api/oauth/authorize, que volta a
// validar o redirect_uri contra a mesma allowlist; aqui apenas se recusa cedo
// (e não se repete) o que não seja um destino permitido.
export async function POST(req: NextRequest) {
  const limited = rateLimitOAuthRequest(req, "register");
  if (limited) return limited;

  const body: unknown = await req.json().catch(() => null);
  const requested =
    typeof body === "object" && body !== null && Array.isArray((body as { redirect_uris?: unknown }).redirect_uris)
      ? (body as { redirect_uris: unknown[] }).redirect_uris
      : [];

  const redirectUris = requested.filter(
    (uri): uri is string => typeof uri === "string" && isAllowedRedirectUri(uri)
  );
  if (redirectUris.length === 0) {
    return NextResponse.json(
      {
        error: "invalid_redirect_uri",
        error_description: "No allowed redirect_uri was provided.",
      },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      client_id: "digital-brain-mcp-client",
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    { status: 201 }
  );
}
