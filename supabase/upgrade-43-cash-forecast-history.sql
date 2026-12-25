-- Cash flow: the 13-week forecast as it stood in each week, so plan and actual can be compared later. The first one of a week stays; it is never written over. Safe to run twice.
create table if not exists public.cf_forecasts (id text primary key, unit_id text not null, week date not null, data jsonb not null, made_by text not null default '', made_at timestamptz not null default now(), unique (unit_id, week));
alter table public.cf_forecasts enable row level security;
drop policy if exists "read" on public.cf_forecasts; create policy "read" on public.cf_forecasts for select to authenticated using (public.wbg_cf_read(unit_id));
revoke all on public.cf_forecasts from anon, authenticated; grant select on public.cf_forecasts to authenticated;
create or replace function public.wbg_cf_save_forecast(p_auth jsonb, p_unit text, p_data jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_week date := date_trunc('week', now() at time zone 'Africa/Addis_Ababa')::date;
begin
  if coalesce(p_unit,'') = '' or p_data is null or jsonb_typeof(p_data) <> 'object' or length(p_data::text) > 400000 then return jsonb_build_object('error','bad_request'); end if;
  if not public.wbg_cf_write(p_unit) then return jsonb_build_object('error','not_allowed'); end if;
  insert into public.cf_forecasts (id, unit_id, week, data, made_by) values (p_unit || '|' || v_week, p_unit, v_week, p_data, trim(coalesce(public.wbg_auth()->>'name',''))) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.wbg_cf_save_forecast(jsonb, text, jsonb) from public, anon; grant execute on function public.wbg_cf_save_forecast(jsonb, text, jsonb) to authenticated;
-- the nightly cash backup also keeps the forecasts, the marks, the order and the questions
do $do$ declare d text := pg_get_functiondef('public.wbg_cf_snapshot(text,text,text)'::regprocedure); a text := $q$'cf_types', coalesce($q$;
begin
  if position('cf_forecasts' in d) = 0 then
    execute replace(d, a, $q$'cf_forecasts', coalesce((select jsonb_agg(to_jsonb(x)) from public.cf_forecasts x), '[]'::jsonb),
    'cf_groups', coalesce((select jsonb_agg(to_jsonb(x)) from public.cf_groups x), '[]'::jsonb),
    'cf_order', coalesce((select jsonb_agg(to_jsonb(x)) from public.cf_order x), '[]'::jsonb),
    'cf_notes', coalesce((select jsonb_agg(to_jsonb(x)) from public.cf_notes x), '[]'::jsonb),
    $q$ || a);
  end if;
end $do$;
