-- Defense in depth for digital_brain_private.mcp_tokens. Today nothing outside
-- the database owner can read it: anon/authenticated have no privileges (REVOKE
-- ALL in 20260918100004), the schema is not exposed by PostgREST, and
-- USAGE on the schema is not granted to those roles. With RLS enabled and no
-- policies, a future accidental GRANT (or exposing the schema) would still
-- return zero rows instead of the token hashes.
--
-- The SECURITY DEFINER functions that read the table (mcp_authorize) run as its
-- owner, which is exempt from RLS, so they are unaffected.
ALTER TABLE digital_brain_private.mcp_tokens ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
