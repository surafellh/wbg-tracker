-- Upgrade 36: business units see the support function units do for them, and the business unit (not the function) accepts it.
-- * public.support_accept keeps the business unit's verdict per task (week + function unit + task id). Nothing is written into the function's plan.
-- * wbg_read_support(week, for_unit): the tasks that function units tagged "Done for" this unit in that week (read-only fields only) with the verdict.
-- * wbg_read_acceptance(week, function_unit): the verdicts on one function unit's tasks, so the function sees the result.
-- * wbg_save_support_accept(...): the unit's leader / planning head / department head (or Group Strategy) accepts or rejects a task once it is Done.
-- Old verdicts typed by function units (fields acc / accBy / accAt inside the plan) still show until the business unit records its own.
-- Safe to run more than once.

create table if not exists public.support_accept (
  week date not null,
  function_unit text not null,
  task_id text not null,
  for_unit text not null default '',
  status text not null default '' check (status in ('', 'Accepted', 'Not accepted')),
  accepted_by text not null default '',
  accepted_on date,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  primary key (week, function_unit, task_id)
);
alter table public.support_accept enable row level security;   -- no direct access: everything goes through the functions below
revoke all on public.support_accept from anon, authenticated;

-- the fields of a task that a business unit may see
create or replace function public.wbg__support_task(e jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', e->>'id', 'ref', coalesce(e->>'ref',''), 'title', coalesce(e->>'title',''), 'outcome', coalesce(e->>'outcome',''),
    'owner', coalesce(e->>'owner',''), 'dept', coalesce(e->>'dept',''), 'due', coalesce(e->>'due',''), 'priority', coalesce(e->>'priority',''),
    'status', coalesce(e->>'status',''), 'pct', e->'pct', 'completedAt', coalesce(e->>'completedAt',''),
    'carried', coalesce((e->>'carried')::boolean, false), 'carriedCount', coalesce((e->>'carriedCount')::int, 0)) $$;

create or replace function public.wbg_read_support(p_week date, p_for text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a jsonb := public.wbg_auth(); res jsonb;
begin
  if coalesce(a->>'role','') = '' or coalesce(p_for,'') = '' then return '[]'::jsonb; end if;
  if not (public.wbg_unit_read(p_for) or public.wbg_unit_ok(a, p_for) or public.wbg_is_approver(a)) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'fn', p.unit_id, 'task', public.wbg__support_task(t.e),
      'acc', case when s.task_id is not null and s.for_unit = p_for then s.status else coalesce(t.e->>'acc','') end,
      'by',  case when s.task_id is not null and s.for_unit = p_for then s.accepted_by else coalesce(t.e->>'accBy','') end,
      'on',  case when s.task_id is not null and s.for_unit = p_for then coalesce(s.accepted_on::text,'') else coalesce(t.e->>'accAt','') end
    ) order by p.unit_id, t.n), '[]'::jsonb)
  into res
  from public.plans p
  cross join lateral jsonb_array_elements(p.tasks) with ordinality as t(e, n)
  left join public.support_accept s on s.week = p.week and s.function_unit = p.unit_id and s.task_id = t.e->>'id'
  where p.week = p_week and t.e->>'forUnit' = p_for and p.unit_id <> p_for;
  return res;
end $$;

create or replace function public.wbg_read_acceptance(p_week date, p_function text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a jsonb := public.wbg_auth(); res jsonb;
begin
  if coalesce(a->>'role','') = '' or coalesce(p_function,'') = '' then return '[]'::jsonb; end if;
  if not (public.wbg_unit_read(p_function) or public.wbg_unit_ok(a, p_function) or public.wbg_is_approver(a)) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', t.e->>'id', 'for', t.e->>'forUnit',
      'acc', case when s.task_id is not null and s.for_unit = t.e->>'forUnit' then s.status else coalesce(t.e->>'acc','') end,
      'by',  case when s.task_id is not null and s.for_unit = t.e->>'forUnit' then s.accepted_by else coalesce(t.e->>'accBy','') end,
      'on',  case when s.task_id is not null and s.for_unit = t.e->>'forUnit' then coalesce(s.accepted_on::text,'') else coalesce(t.e->>'accAt','') end)), '[]'::jsonb)
  into res
  from public.plans p
  cross join lateral jsonb_array_elements(p.tasks) as t(e)
  left join public.support_accept s on s.week = p.week and s.function_unit = p.unit_id and s.task_id = t.e->>'id'
  where p.week = p_week and p.unit_id = p_function and coalesce(t.e->>'forUnit','') not in ('', 'internal');
  return res;
end $$;

create or replace function public.wbg_save_support_accept(p_week date, p_function text, p_task text, p_status text, p_by text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare a jsonb := public.wbg_auth(); e jsonb; v_for text; v_by text := left(trim(coalesce(p_by,'')), 60); v_done boolean; v_name text := trim(coalesce(a->>'name',''));
begin
  if coalesce(a->>'role','') = '' then return jsonb_build_object('error','not_allowed'); end if;
  if coalesce(p_status,'') not in ('', 'Accepted', 'Not accepted') then return jsonb_build_object('error','bad_request'); end if;
  select t.e into e from public.plans p cross join lateral jsonb_array_elements(p.tasks) as t(e)
   where p.week = p_week and p.unit_id = p_function and t.e->>'id' = p_task limit 1;
  if e is null then return jsonb_build_object('error','not_found'); end if;
  v_for := coalesce(e->>'forUnit','');
  if v_for in ('', 'internal') then return jsonb_build_object('error','bad_request'); end if;
  if not (public.wbg_is_approver(a) or public.wbg_unit_lead(a, v_for)) then return jsonb_build_object('error','not_allowed'); end if;
  v_done := coalesce(e->>'status','') = 'Done' or coalesce((e->>'pct')::numeric, 0) >= 100;
  if coalesce(p_status,'') <> '' and not v_done then return jsonb_build_object('error','not_done'); end if;
  if v_by = '' then v_by := v_name; end if;
  insert into public.support_accept (week, function_unit, task_id, for_unit, status, accepted_by, accepted_on, updated_by, updated_at)
  values (p_week, p_function, p_task, v_for, coalesce(p_status,''), case when coalesce(p_status,'') = '' then '' else v_by end,
          case when coalesce(p_status,'') = '' then null else (now() at time zone 'Africa/Addis_Ababa')::date end, v_name, now())
  on conflict (week, function_unit, task_id) do update set for_unit = excluded.for_unit, status = excluded.status, accepted_by = excluded.accepted_by,
          accepted_on = excluded.accepted_on, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.wbg_read_support(date, text), public.wbg_read_acceptance(date, text), public.wbg_save_support_accept(date, text, text, text, text) from public, anon;
grant execute on function public.wbg_read_support(date, text), public.wbg_read_acceptance(date, text), public.wbg_save_support_accept(date, text, text, text, text) to authenticated;
