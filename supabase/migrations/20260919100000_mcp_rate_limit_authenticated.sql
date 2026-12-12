-- Fixes 20260918100003_mcp_rate_limit.sql: increment_mcp_rate_limit was
-- SECURITY INVOKER and callable by `anon`, but `anon` has no privileges on
-- public.mcp_rate_limit, so every call failed with 42501 and the fail-closed
-- limiter in lib/mcp-rate-limit.ts answered 429 to every request.
--
-- It cannot simply be made SECURITY DEFINER while staying callable by any
-- holder of the public anon key: anyone could then bump the counter past the
-- limit and lock the owner out. So the function now authenticates first, via
-- mcp_authorize(p_token), and only token holders can increment. The one-minute
-- window is computed here from now() instead of trusted from the caller.
--
-- An unknown/revoked token raises 28000 (from mcp_authorize), which the app
-- maps to 401; any other failure is mapped to 503, not 429.
DROP FUNCTION IF EXISTS public.increment_mcp_rate_limit(timestamptz);

CREATE FUNCTION public.increment_mcp_rate_limit(p_token text)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_count integer;
BEGIN
 PERFORM digital_brain_private.mcp_authorize(p_token);

 INSERT INTO public.mcp_rate_limit (window_start, request_count)
 VALUES (date_trunc('minute', now()), 1)
 ON CONFLICT (window_start)
 DO UPDATE SET request_count = public.mcp_rate_limit.request_count + 1
 RETURNING request_count INTO v_count;

 RETURN v_count;
END $function$;

REVOKE ALL ON FUNCTION public.increment_mcp_rate_limit(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_mcp_rate_limit(text) TO anon;

-- The table is only ever touched by the SECURITY DEFINER function above (owner
-- bypasses RLS); with RLS on and no policies, PostgREST roles get nothing even
-- if a grant is added by mistake later.
ALTER TABLE public.mcp_rate_limit ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
