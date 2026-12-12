import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "./env";

/**
 * Plain Supabase client for MCP tool calls: no cookies, no session, no
 * <Database> typing yet (the mcp_* RPC functions this calls aren't in
 * src/types/database.ts until `npm run db:types` runs against a schema
 * that has them -- i.e. after these migrations are applied). Every mcp_*
 * RPC re-verifies its own p_token independently; this client carries no
 * privilege of its own beyond the public anon/publishable key.
 */
export function createMcpSupabaseClient() {
  const { url, key } = getSupabaseEnv();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
