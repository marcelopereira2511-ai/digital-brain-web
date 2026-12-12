import { NextRequest, NextResponse } from "next/server";
import { issueAuthorizationCode } from "@/lib/oauth-code";
import { findMatchingToken } from "@/lib/mcp-auth";
import { sha256Hex } from "@/lib/token-hash";
import {
  escapeHtml,
  isAllowedRedirectUri,
  isSupportedCodeChallengeMethod,
  isValidCodeChallenge,
  isValidState,
  readForm,
} from "@/lib/oauth-request";
import { rateLimitOAuthRequest } from "@/lib/oauth-rate-limit";

interface AuthorizeParams {
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

// Todos os parâmetros vêm do URL/formulário, ou seja, de quem construiu o
// link. Só passam se forem aceitáveis; caso contrário o pedido é recusado sem
// repetir nada do que foi enviado (nem no HTML, nem num redirect).
function validateParams(
  redirectUri: string,
  state: string,
  codeChallenge: string,
  codeChallengeMethod: string | null
): AuthorizeParams | null {
  if (!isAllowedRedirectUri(redirectUri)) return null;
  if (!isValidState(state)) return null;
  if (!isValidCodeChallenge(codeChallenge)) return null;
  if (!isSupportedCodeChallengeMethod(codeChallengeMethod)) return null;
  return { redirectUri, state, codeChallenge };
}

function invalidRequest(): NextResponse {
  return new NextResponse("Pedido de autorização inválido.", {
    status: 400,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

// GET → mostra um formulário simples a pedir a password (o MCP_AUTH_TOKEN).
// Como és o único utilizador, isto substitui o "ecrã de login" que um
// serviço multi-utilizador teria — mas continua a exigir o segredo,
// por isso ninguém consegue autorizar-se a não ser quem o conhece.
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const valid = validateParams(
    params.get("redirect_uri") ?? "",
    params.get("state") ?? "",
    params.get("code_challenge") ?? "",
    params.get("code_challenge_method")
  );
  if (!valid) return invalidRequest();

  const html = `
    <!DOCTYPE html>
    <html lang="pt">
      <head><meta charset="utf-8" /><title>Autorizar Digital Brain</title></head>
      <body style="font-family: sans-serif; max-width: 400px; margin: 80px auto;">
        <h2>Autorizar acesso ao Digital Brain</h2>
        <form method="POST">
          <input type="hidden" name="redirect_uri" value="${escapeHtml(valid.redirectUri)}" />
          <input type="hidden" name="state" value="${escapeHtml(valid.state)}" />
          <input type="hidden" name="code_challenge" value="${escapeHtml(valid.codeChallenge)}" />
          <label>Password:</label><br/>
          <input type="password" name="token"
                 style="width: 100%; padding: 8px; margin: 8px 0; box-sizing: border-box;" />
          <button type="submit" style="padding: 8px 16px;">Autorizar</button>
        </form>
      </body>
    </html>
  `;

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

// POST → valida a password e redirecciona de volta ao Claude com o código
export async function POST(req: NextRequest) {
  const limited = rateLimitOAuthRequest(req, "authorize");
  if (limited) return limited;

  const form = await readForm(req);
  if (!form) return invalidRequest();
  const token = form.get("token")?.toString() ?? "";

  // Os campos escondidos podem ter sido forjados (POST directo, sem passar
  // pelo GET), por isso são validados outra vez aqui.
  const valid = validateParams(
    form.get("redirect_uri")?.toString() ?? "",
    form.get("state")?.toString() ?? "",
    form.get("code_challenge")?.toString() ?? "",
    form.get("code_challenge_method")?.toString() ?? null
  );
  if (!valid) return invalidRequest();

  const matchedToken = findMatchingToken(token);
  if (!matchedToken) {
    return new NextResponse("Password incorreta.", { status: 401 });
  }

  // O código carrega o hash do token validado (um por portátil), nunca o token:
  // é assinado mas legível por quem o vir. /api/oauth/token volta ao token
  // através deste hash.
  const code = issueAuthorizationCode(
    valid.codeChallenge,
    valid.redirectUri,
    sha256Hex(matchedToken)
  );

  const redirectUrl = new URL(valid.redirectUri);
  redirectUrl.searchParams.set("code", code);
  if (valid.state) redirectUrl.searchParams.set("state", valid.state);

  // 303 (não o 307 por omissão): um 307 manda o browser repetir o POST, com o
  // corpo do formulário -- incluindo a password -- no destino do redirect.
  return NextResponse.redirect(redirectUrl.toString(), 303);
}
