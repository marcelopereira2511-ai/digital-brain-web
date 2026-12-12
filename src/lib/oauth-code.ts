import crypto from "crypto";

export interface CodePayload {
  challenge: string; // code_challenge (S256) do pedido original
  redirectUri: string;
  exp: number; // timestamp de expiração (segundos desde epoch)
  tokenHash: string; // sha256(hex) do token de MCP_AUTH_TOKENS validado no ecrã de autorização
}

const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

// RFC 7636 section 4.1: 43 to 128 characters from the unreserved set. A shorter
// verifier has too little entropy to be a defence against a stolen code.
const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;

/**
 * Em vez de guardar o "authorization code" numa base de dados ou em
 * memória (frágil em serverless — cada invocação pode ser uma instância
 * diferente), assinamos o próprio código com HMAC. Ele carrega os dados
 * de que precisamos e prova-se a si próprio: se a assinatura bater
 * certo, sabemos que fomos nós a emiti-lo e que não foi alterado.
 *
 * O código é assinado mas NÃO cifrado: qualquer pessoa que o veja (URL de
 * redirecção, histórico, logs) consegue ler o payload. Por isso leva apenas o
 * hash do token, nunca o token — quem intercepta o código não fica com a
 * credencial, e o PKCE continua a servir o seu propósito.
 */

// O código é legível por quem o vir, por isso um segredo fraco permitiria
// descobri-lo offline e forjar códigos. 32 caracteres = openssl rand -hex 16 no
// mínimo; o recomendado é openssl rand -hex 32.
const MIN_SIGNING_SECRET_LENGTH = 32;

function getSigningSecret(): string {
  const secret = process.env.MCP_OAUTH_SIGNING_SECRET;
  if (!secret) {
    throw new Error("MCP_OAUTH_SIGNING_SECRET não está definido.");
  }
  if (secret.length < MIN_SIGNING_SECRET_LENGTH) {
    throw new Error(
      `MCP_OAUTH_SIGNING_SECRET tem de ter pelo menos ${MIN_SIGNING_SECRET_LENGTH} caracteres (openssl rand -hex 32).`
    );
  }
  return secret;
}

function sign(data: string): string {
  return crypto.createHmac("sha256", getSigningSecret()).update(data).digest("base64url");
}

function isCodePayload(value: unknown): value is CodePayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.challenge === "string" &&
    typeof candidate.redirectUri === "string" &&
    typeof candidate.exp === "number" &&
    Number.isFinite(candidate.exp) &&
    typeof candidate.tokenHash === "string" &&
    TOKEN_HASH_PATTERN.test(candidate.tokenHash)
  );
}

export function issueAuthorizationCode(
  challenge: string,
  redirectUri: string,
  tokenHash: string
): string {
  const payload: CodePayload = {
    challenge,
    redirectUri,
    exp: Math.floor(Date.now() / 1000) + 60 * 5, // válido 5 minutos
    tokenHash,
  };

  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function verifyAuthorizationCode(
  code: string,
  redirectUri: string
): CodePayload | null {
  const [data, signature, ...extra] = code.split(".");
  if (!data || !signature || extra.length > 0) return null;

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(sign(data));
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  // Also rejects codes minted before the hash change (they carried `token`).
  if (!isCodePayload(payload)) return null;

  if (payload.exp < Math.floor(Date.now() / 1000)) return null; // expirado
  if (payload.redirectUri !== redirectUri) return null;

  return payload;
}

export function verifyPkce(codeVerifier: string, codeChallenge: string): boolean {
  if (!CODE_VERIFIER_PATTERN.test(codeVerifier) || !codeChallenge) return false;
  const computed = Buffer.from(
    crypto.createHash("sha256").update(codeVerifier).digest("base64url")
  );
  const expected = Buffer.from(codeChallenge);
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}
