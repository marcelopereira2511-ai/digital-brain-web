-- Two related fixes to digital_brain_private.mcp_tokens, in one migration
-- because they touch the same table and the same function.
--
-- 1) The two rows were inserted with the literal '<' and '>' from a copy-paste
--    placeholder still around them (66 chars instead of 64), so no real token
--    ever matched and every mcp_* RPC answered "Invalid or revoked MCP token".
--    Strip them once, here.
-- 2) Store only sha256(token), never the token itself: a database dump or a
--    read-only DB credential must not be enough to impersonate an MCP client.
--    The plaintext column is dropped; MCP_AUTH_TOKENS in .env.local remains the
--    place the raw tokens live.
--
-- Replayable on a fresh database: with no wrapped rows step 1 is a no-op.
UPDATE digital_brain_private.mcp_tokens
   SET token = substr(token, 2, length(token) - 2)
 WHERE token ~ '^<[0-9a-f]{64}>$';

ALTER TABLE digital_brain_private.mcp_tokens ADD COLUMN token_hash text;
UPDATE digital_brain_private.mcp_tokens
   SET token_hash = encode(sha256(convert_to(token, 'utf8')), 'hex');
ALTER TABLE digital_brain_private.mcp_tokens ALTER COLUMN token_hash SET NOT NULL;

-- Dropping the column also drops the old primary key on it.
ALTER TABLE digital_brain_private.mcp_tokens DROP COLUMN token;
ALTER TABLE digital_brain_private.mcp_tokens ADD CONSTRAINT mcp_tokens_pkey PRIMARY KEY (token_hash);
ALTER TABLE digital_brain_private.mcp_tokens
  ADD CONSTRAINT mcp_tokens_token_hash_format CHECK (token_hash ~ '^[0-9a-f]{64}$');

CREATE OR REPLACE FUNCTION digital_brain_private.mcp_authorize(p_token text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid;
BEGIN
 IF p_token IS NULL OR NOT EXISTS (
   SELECT 1 FROM digital_brain_private.mcp_tokens
   WHERE token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex')
     AND revoked_at IS NULL
 ) THEN
   RAISE EXCEPTION 'Invalid or revoked MCP token.' USING ERRCODE = '28000';
 END IF;

 v_owner_id := digital_brain_private.mcp_owner_id();

 PERFORM set_config(
   'request.jwt.claims',
   jsonb_build_object('sub', v_owner_id, 'role', 'authenticated', 'aal', 'aal2')::text,
   true
 );

 RETURN v_owner_id;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.mcp_authorize(text) FROM PUBLIC, anon, authenticated;

-- The way to register a device token from now on. It refuses anything that is
-- not exactly 64 hex characters (openssl rand -hex 32), which is what would
-- have caught the wrapped '<...>' values above, and stores only the hash.
-- Run it from the SQL editor (postgres); it is not reachable through the API.
CREATE OR REPLACE FUNCTION digital_brain_private.add_mcp_token(p_token text, p_label text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
   RAISE EXCEPTION 'Token must be exactly 64 lowercase hex characters (openssl rand -hex 32), without quotes or brackets.';
 END IF;
 IF p_label IS NULL OR btrim(p_label) = '' THEN
   RAISE EXCEPTION 'A label is required.';
 END IF;
 INSERT INTO digital_brain_private.mcp_tokens (token_hash, label)
 VALUES (encode(sha256(convert_to(p_token, 'utf8')), 'hex'), p_label);
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.add_mcp_token(text, text) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
