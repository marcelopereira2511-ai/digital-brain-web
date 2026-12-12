-- Per-minute request counter for /api/mcp, checked in lib/mcp-rate-limit.ts
-- right after auth and before any tool logic runs. One row per minute
-- window; increment_mcp_rate_limit is called once per request and returns
-- the running count for that window so the caller can compare it against
-- MCP_RATE_LIMIT_PER_MINUTE. No cleanup job for now -- volume is far too low
-- for personal use to matter; left as a future note, not a blocker.
create table if not exists mcp_rate_limit (
  window_start timestamptz primary key,
  request_count integer not null default 0
);

create or replace function increment_mcp_rate_limit(p_window_start timestamptz)
returns integer
language plpgsql
as $$
declare
  v_count integer;
begin
  insert into mcp_rate_limit (window_start, request_count)
  values (p_window_start, 1)
  on conflict (window_start)
  do update set request_count = mcp_rate_limit.request_count + 1
  returning request_count into v_count;

  return v_count;
end;
$$;

REVOKE ALL ON FUNCTION increment_mcp_rate_limit(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION increment_mcp_rate_limit(timestamptz) TO anon;
REVOKE ALL ON TABLE mcp_rate_limit FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
