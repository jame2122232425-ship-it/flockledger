revoke all on function public.check_auth_attempt(text, text, integer, integer)
  from public, anon, authenticated;
revoke all on function public.record_auth_attempt(text, text, integer)
  from public, anon, authenticated;
revoke all on public.auth_attempt_limits from public, anon, authenticated;

grant execute on function public.consume_auth_attempt_server(text, text, integer, integer)
  to service_role;
