import { NextRequest, NextResponse } from "next/server";
import { createMcpHandler, McpServer, type AuthInfo, type McpRequestContext } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { isAuthorized, extractToken } from "@/lib/mcp-auth";
import { checkRateLimit } from "@/lib/mcp-rate-limit";
import { describeToolError } from "@/lib/mcp-errors";
import { createMcpSupabaseClient } from "@/lib/supabase/mcp";

export const runtime = "nodejs";

const CONFIDENCE_VALUES = ["EXTRACTED", "INFERRED", "AMBIGUOUS"] as const;
const PENDING_STATUS_VALUES = ["pending", "in_progress", "paused", "done"] as const;
const PROJECT_STATUS_VALUES = ["active", "paused", "closed"] as const;

// Same blank definition as the DB CHECKs (btrim(x, E' \t\r\n')): a string made
// entirely of spaces, tabs, CRs and LFs counts as blank, not just spaces.
const ALL_WHITESPACE_RE = /^[ \t\r\n]*$/;
const notBlank = (value: string) => !ALL_WHITESPACE_RE.test(value);
const BLANK_MESSAGE = "Não pode ficar vazio ou conter só espaços/tabs/quebras de linha.";

const playbookTitleSchema = z.string().min(1).max(200).refine(notBlank, BLANK_MESSAGE);
const playbookSummarySchema = z.string().min(1).max(2000).refine(notBlank, BLANK_MESSAGE);

// The DB's CHECK caps content at 102400 bytes (octet_length), not characters.
// .max() on a Zod string counts UTF-16 units, which undercounts any
// multi-byte character (accents, emoji, ...), so a string under the char
// limit could still be rejected by the DB. Count UTF-8 bytes here too, so
// both layers reject the same inputs.
const PLAYBOOK_CONTENT_MAX_BYTES = 102400;
const CONTENT_SIZE_MESSAGE = `O content não pode exceder ${PLAYBOOK_CONTENT_MAX_BYTES} bytes em UTF-8 (conta bytes, não caracteres).`;
const playbookContentSchema = z
  .string()
  .min(1)
  .refine(notBlank, BLANK_MESSAGE)
  .refine((value) => Buffer.byteLength(value, "utf8") <= PLAYBOOK_CONTENT_MAX_BYTES, CONTENT_SIZE_MESSAGE);

const WRITE_CHECKLIST =
  "Antes de chamares esta ferramenta, confirma: " +
  "(1) o project_id é mesmo o projecto de que se está a falar na conversa; " +
  "(2) confidence reflecte honestamente se isto foi dito explicitamente (EXTRACTED) ou é interpretação tua (INFERRED/AMBIGUOUS); " +
  "(3) isto não duplica uma entrada já registada (ex.: o mesmo evento relatado duas vezes); " +
  "(4) não faltam campos obrigatórios.";

// Claude Desktop and claude.ai don't read this field yet (they only read tool
// descriptions); the same text also goes into Project instructions there.
// Keep this under ~2 KB — see docs/digital-brain-guia-e-briefs.md section 1.
const SERVER_INSTRUCTIONS =
  "Digital Brain — base de conhecimento do Marcelo (projectos, resumos, mensagens, acções pendentes). " +
  "Fonte principal; o Obsidian é só backup.\n\n" +
  "MODELO\n" +
  "- project → summary_log (histórico de resumos; o mais recente fica em project.summary), whatsapp_log (mensagens), pending_actions.\n" +
  "- Daily Log é alimentado só por triggers: não há ferramenta para escrever lá.\n\n" +
  "LEITURA\n" +
  "- Começa com list_projects; depois read_project só no projecto em causa.\n" +
  "- Na mesma conversa, não repitas read_project completo. Para actualizar, usa p_since = as_of da leitura anterior.\n" +
  "- Se messages_total / summary_log_total > itens devolvidos, há histórico antigo que não estás a ver: di-lo, não assumas.\n\n" +
  "ESCRITA — confirma sempre antes:\n" +
  "1. project_id certo (confirma pelo título).\n" +
  "2. confidence honesto: EXTRACTED = dito explicitamente pelo Marcelo; INFERRED = interpretação tua; AMBIGUOUS = incerto.\n" +
  "3. Não duplicar: verifica se o mesmo evento já existe.\n" +
  "4. Campos obrigatórios completos.\n" +
  "- Uma acção aberta (pending/in_progress) por projecto. Se já existir, a nova fica em fila (queued) e é promovida automaticamente quando a aberta fechar ou for pausada. Informa o Marcelo da posição na fila.\n" +
  "- Autoria (recorded_by = mcp) é automática.\n" +
  "- Datas: hora de Lisboa; due_date = AAAA-MM-DD, sem hora.\n" +
  "- Mantém o idioma original do conteúdo.\n" +
  "- Só escrever quando o Marcelo pede ou confirma; em caso de dúvida, perguntar primeiro.";

function toToolResult(data: unknown, error: { code?: string; message: string } | null) {
  if (error) {
    // The raw message can name constraints and columns: keep it in the server
    // log and give the client a fixed, actionable one.
    console.error("MCP tool failed:", error.code ?? "no code", error.message);
    return { content: [{ type: "text" as const, text: describeToolError(error) }], isError: true };
  }
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function mcpServerFactory({ authInfo }: McpRequestContext): McpServer {
  const server = new McpServer(
    { name: "digital-brain", version: "1.0.0" },
    { instructions: SERVER_INSTRUCTIONS }
  );
  const supabase = createMcpSupabaseClient();
  const token = authInfo?.token;

  function requireToken(): string {
    if (!token) throw new Error("Missing MCP auth token.");
    return token;
  }

  server.registerTool(
    "list_projects",
    {
      description: "Lista os projectos do Digital Brain, opcionalmente filtrados por estado.",
      inputSchema: z.object({
        status: z.enum(["active", "paused", "closed", "archived"]).optional(),
      }),
    },
    async ({ status }) => {
      const { data, error } = await supabase.rpc("mcp_list_projects", {
        p_token: requireToken(),
        p_status: status ?? null,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "read_project",
    {
      description:
        "Lê o detalhe de um projecto: dados, todas as acções pendentes e, das entradas de summary e das " +
        "mensagens, apenas as mais recentes (mais novas primeiro). summary_log_total, messages_total e " +
        "limits são sempre os totais e limites reais. p_since (opcional): devolve só o que mudou desde " +
        "essa data — usa o as_of da resposta anterior, nunca o teu relógio. Sem p_since, devolve tudo " +
        "(sujeito aos limites).",
      inputSchema: z.object({
        project_id: z.string().uuid(),
        p_since: z.string().datetime({ offset: true }).optional(),
      }),
    },
    async ({ project_id, p_since }) => {
      const { data, error } = await supabase.rpc("mcp_read_project", {
        p_token: requireToken(),
        p_project_id: project_id,
        p_since: p_since ?? null,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "list_pending_actions",
    {
      description: "Lista acções pendentes, opcionalmente filtradas por projecto e/ou estado.",
      inputSchema: z.object({
        project_id: z.string().uuid().optional(),
        status: z.enum(PENDING_STATUS_VALUES).optional(),
      }),
    },
    async ({ project_id, status }) => {
      const { data, error } = await supabase.rpc("mcp_list_pending_actions", {
        p_token: requireToken(),
        p_project_id: project_id ?? null,
        p_status: status ?? null,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "create_project",
    {
      description: `Cria um novo projecto. ${WRITE_CHECKLIST}`,
      inputSchema: z.object({
        title: z.string().min(1),
        description: z.string().optional(),
        status: z.enum(PROJECT_STATUS_VALUES).optional(),
      }),
    },
    async ({ title, description, status }) => {
      const { data, error } = await supabase.rpc("mcp_create_project", {
        p_token: requireToken(),
        p_title: title,
        p_description: description ?? null,
        p_status: status ?? "active",
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "add_summary_entry",
    {
      description: `Adiciona uma nova entrada cronológica ao histórico de summary de um projecto. ${WRITE_CHECKLIST}`,
      inputSchema: z.object({
        project_id: z.string().uuid(),
        title: z.string().min(1),
        content: z.string().min(1),
        confidence: z.enum(CONFIDENCE_VALUES),
      }),
    },
    async ({ project_id, title, content, confidence }) => {
      const { data, error } = await supabase.rpc("mcp_add_summary_entry", {
        p_token: requireToken(),
        p_project_id: project_id,
        p_title: title,
        p_content: content,
        p_confidence: confidence,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "update_summary_entry",
    {
      description:
        `Edita title e/ou content de uma entrada de summary. updated_at: o de read_project, tal e qual. ${WRITE_CHECKLIST}`,
      inputSchema: z
        .object({
          project_id: z.string().uuid(),
          entry_id: z.string().uuid(),
          updated_at: z.string().datetime({ offset: true }),
          title: z.string().min(1).refine(notBlank, BLANK_MESSAGE).optional(),
          content: z.string().min(1).refine(notBlank, BLANK_MESSAGE).optional(),
        })
        .refine((v) => v.title !== undefined || v.content !== undefined, {
          message: "Indica pelo menos um de title ou content.",
        }),
    },
    async ({ project_id, entry_id, updated_at, title, content }) => {
      const { data, error } = await supabase.rpc("mcp_update_summary_entry", {
        p_token: requireToken(),
        p_project_id: project_id,
        p_entry_id: entry_id,
        p_expected_updated_at: updated_at,
        p_title: title ?? null,
        p_content: content ?? null,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "add_message",
    {
      description: `Regista uma mensagem numa conversa de um projecto. ${WRITE_CHECKLIST}`,
      inputSchema: z.object({
        project_id: z.string().uuid(),
        sender: z.string().min(1),
        message: z.string().min(1),
        sent_at: z.string().datetime({ offset: true }),
        title: z.string().min(1),
        confidence: z.enum(CONFIDENCE_VALUES),
      }),
    },
    async ({ project_id, sender, message, sent_at, title, confidence }) => {
      const { data, error } = await supabase.rpc("mcp_add_message", {
        p_token: requireToken(),
        p_project_id: project_id,
        p_sender: sender,
        p_message: message,
        p_sent_at: sent_at,
        p_title: title,
        p_confidence: confidence,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "create_pending_action",
    {
      description:
        "Cria uma nova acção pendente associada a um projecto. Só pode haver uma acção aberta " +
        "(pending ou in_progress) por projecto: se já existir uma, esta fica em fila (queued) e é " +
        "promovida quando a aberta terminar ou pausar — a resposta indica a posição. due_date é " +
        `uma data (YYYY-MM-DD), sem hora nem fuso. ${WRITE_CHECKLIST}`,
      inputSchema: z.object({
        project_id: z.string().uuid(),
        title: z.string().min(1),
        description: z.string().optional(),
        due_date: z.iso.date().optional(),
        confidence: z.enum(CONFIDENCE_VALUES),
      }),
    },
    async ({ project_id, title, description, due_date, confidence }) => {
      const { data, error } = await supabase.rpc("mcp_create_pending_action", {
        p_token: requireToken(),
        p_project_id: project_id,
        p_title: title,
        p_description: description ?? null,
        p_due_date: due_date ?? null,
        p_confidence: confidence,
      });
      if (error) return toToolResult(data, error);
      const action = data as { status?: string };
      if (action.status !== "queued") return toToolResult(data, null);

      // A separate query, not atomic with the insert above: another write
      // could shift the count in between, so this is a best-effort position,
      // not a guaranteed-exact one.
      const { data: queued, error: queueError } = await supabase.rpc("mcp_list_pending_actions", {
        p_token: requireToken(),
        p_project_id: project_id,
        p_status: "queued",
      });
      if (queueError || !Array.isArray(queued)) return toToolResult(data, null);
      return toToolResult({ ...action, queue_position: queued.length }, null);
    }
  );

  server.registerTool(
    "update_pending_action_status",
    {
      description:
        "Actualiza o estado de uma acção pendente. Reabrir/retomar com outra aberta entra em " +
        `fila. queued nunca se pede aqui. ${WRITE_CHECKLIST}`,
      inputSchema: z.object({
        action_id: z.string().uuid(),
        status: z.enum(PENDING_STATUS_VALUES),
      }),
    },
    async ({ action_id, status }) => {
      const { data, error } = await supabase.rpc("mcp_update_pending_action_status", {
        p_token: requireToken(),
        p_action_id: action_id,
        p_status: status,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "list_playbooks",
    {
      description:
        "Lista os playbooks (biblioteca de texto de referência, sem ligação a projecto), devolvendo " +
        "só metadados — id, title, summary, created_at, updated_at. Para o texto completo usa get_playbook.",
      inputSchema: z.object({}),
    },
    async () => {
      const { data, error } = await supabase.rpc("mcp_list_playbooks", {
        p_token: requireToken(),
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "get_playbook",
    {
      description: "Lê um playbook completo (title, summary, content) pelo id.",
      inputSchema: z.object({
        playbook_id: z.string().uuid(),
      }),
    },
    async ({ playbook_id }) => {
      const { data, error } = await supabase.rpc("mcp_get_playbook", {
        p_token: requireToken(),
        p_playbook_id: playbook_id,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "create_playbook",
    {
      description:
        "Cria um novo playbook (texto de referência reutilizável, sem ligação a projecto). Confirma " +
        "antes: não duplica um playbook já existente (verifica com list_playbooks) e content é o texto " +
        "completo pretendido (máx. 100 KB).",
      inputSchema: z.object({
        title: playbookTitleSchema,
        summary: playbookSummarySchema,
        content: playbookContentSchema,
      }),
    },
    async ({ title, summary, content }) => {
      const { data, error } = await supabase.rpc("mcp_create_playbook", {
        p_token: requireToken(),
        p_title: title,
        p_summary: summary,
        p_content: content,
      });
      return toToolResult(data, error);
    }
  );

  server.registerTool(
    "update_playbook",
    {
      description:
        "Actualiza um playbook existente. title/summary/content omitidos mantêm o valor actual; os " +
        "passados substituem directamente — não há histórico de versões, por isso confirma antes que a " +
        "substituição é intencional.",
      inputSchema: z.object({
        playbook_id: z.string().uuid(),
        title: playbookTitleSchema.optional(),
        summary: playbookSummarySchema.optional(),
        content: playbookContentSchema.optional(),
      }),
    },
    async ({ playbook_id, title, summary, content }) => {
      const { data, error } = await supabase.rpc("mcp_update_playbook", {
        p_token: requireToken(),
        p_playbook_id: playbook_id,
        p_title: title ?? null,
        p_summary: summary ?? null,
        p_content: content ?? null,
      });
      return toToolResult(data, error);
    }
  );

  return server;
}

const mcpHandler = createMcpHandler(mcpServerFactory);

function unauthorizedResponse(req: NextRequest) {
  // Este cabeçalho é o que permite ao Claude descobrir onde está o
  // teu "servidor de autorização" e arrancar o fluxo OAuth sozinho,
  // caso não tenha (ou não use) o token estático.
  const resourceMetadataUrl = new URL(
    "/.well-known/oauth-protected-resource",
    req.nextUrl.origin
  ).toString();

  return new NextResponse(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl}"`,
    },
  });
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return unauthorizedResponse(req);
  }

  // isAuthorized() only passes when a token is present.
  const token = extractToken(req)!;

  const { status } = await checkRateLimit(token);
  if (status === "unauthorized") {
    // Valid per MCP_AUTH_TOKENS but unknown/revoked in the database.
    return unauthorizedResponse(req);
  }
  if (status === "unavailable") {
    // The limiter itself is broken; fail closed but do not pose as a client
    // problem (429) so outages are visible.
    return NextResponse.json(
      { error: "rate_limiter_unavailable" },
      { status: 503, headers: { "Retry-After": "30" } }
    );
  }
  if (status === "limited") {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  const authInfo: AuthInfo = {
    token,
    clientId: "digital-brain-mcp-client",
    scopes: ["read", "write"],
  };

  return mcpHandler.fetch(req, { authInfo });
}
