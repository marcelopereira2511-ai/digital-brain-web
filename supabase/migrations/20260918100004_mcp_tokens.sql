-- One MCP bearer token per device (laptop principal / lenovo), not one
-- shared secret: each Postgres RPC an MCP tool calls verifies its own
-- p_token against this table independently of the Next.js layer's own
-- check in lib/mcp-auth.ts, since the RPCs are reachable directly over
-- Supabase's REST API by anyone holding the public anon key. Never exposed
-- to PostgREST itself (digital_brain_private schema, REVOKE ALL below) --
-- only readable from inside SECURITY DEFINER function bodies in this schema.
-- No live token values are inserted by this migration; those are inserted
-- out-of-band (not committed to git) after this table exists.
create table if not exists digital_brain_private.mcp_tokens (
  token text primary key,
  label text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

REVOKE ALL ON TABLE digital_brain_private.mcp_tokens FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
