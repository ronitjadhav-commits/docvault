-- =============================================================================
-- Error reports are kept for 90 days, then removed (19-12-2026).
--
-- No scheduled job or extension is needed: every new report first removes the reports older than 90 days. The
-- table is small and indexed on occurred_at, so this costs nothing noticeable. The admin page shows the last 7 days.
-- =============================================================================

create or replace function public.report_error(p_page text, p_message text, p_version text default null, p_browser text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  delete from public.error_reports where occurred_at < now() - interval '90 days';
  -- at most 30 reports an hour per account (a broken page must not flood the table)
  if (select count(*) from public.error_reports where user_id = auth.uid() and occurred_at > now() - interval '1 hour') >= 30 then
    return;
  end if;
  insert into public.error_reports (user_id, page, message, app_version, browser)
  values (
    auth.uid(),
    left(regexp_replace(coalesce(p_page, '?'), '[0-9a-f]{8}-[0-9a-f-]{27,}', ':id', 'gi'), 120),
    left(public.mask_numbers(p_message), 500),
    left(p_version, 40),
    left(p_browser, 160));
end;
$$;
revoke execute on function public.report_error(text, text, text, text) from public, anon;
grant execute on function public.report_error(text, text, text, text) to authenticated;

comment on table public.error_reports is 'App errors for the admin page: page name, cleaned error text, version, browser. No document data. Kept 90 days.';
