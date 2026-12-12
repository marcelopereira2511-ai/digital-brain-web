-- mcp_owner_id() resolved the owner with `SELECT id FROM auth.users LIMIT 1`:
-- no ORDER BY, so if a second auth user ever existed (an invite, an
-- admin-created or anonymous user, signups switched on by mistake) every MCP
-- read/write could silently be attributed to the wrong user. The app is
-- single-owner by design, so make that an enforced invariant: fail loudly
-- unless there is exactly one user.
--
-- The error is a plain P0001 (not 28000), so the app reports it as a server-side
-- problem (503 from the rate limiter, an error result from a tool) rather than
-- as a bad token.
CREATE OR REPLACE FUNCTION digital_brain_private.mcp_owner_id()
 RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
 v_count integer;
 v_owner_id uuid;
BEGIN
 SELECT count(*), min(id::text)::uuid INTO v_count, v_owner_id FROM auth.users;
 IF v_count <> 1 THEN
  RAISE EXCEPTION 'MCP requires exactly one user in auth.users (found %).', v_count;
 END IF;
 RETURN v_owner_id;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.mcp_owner_id() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
