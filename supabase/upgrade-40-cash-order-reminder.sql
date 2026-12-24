-- Cash flow: (1) the order of the lines in the weekly plan, moved up and down by the people who fill it in;
-- (2) a daily message when a unit's cash was not updated. It is OFF until a super admin turns it on in Cash flow > Enter data. Safe to run twice.

-- ---------- 1. order ----------
create table if not exists public.cf_order (item_id text primary key, unit_id text not null, pos int not null, updated_by text not null default '', updated_at timestamptz not null default now());
alter table public.cf_order enable row level security;
drop policy if exists "read" on public.cf_order; create policy "read" on public.cf_order for select to authenticated using (public.wbg_cf_read(unit_id));
revoke all on public.cf_order from anon, authenticated; grant select on public.cf_order to authenticated;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='cf_order') then alter publication supabase_realtime add table public.cf_order; end if;
end $$;
create or replace function public.wbg_cf_set_order(p_auth jsonb, p_ids text[]) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_name text := trim(coalesce(public.wbg_auth()->>'name','')); 
begin
  if coalesce(array_length(p_ids, 1), 0) not between 1 and 1000 then return jsonb_build_object('error','bad_request'); end if;
  if exists (select 1 from (select distinct unit_id from public.cf_items where id = any(p_ids)) u where not public.wbg_cf_write(u.unit_id)) then return jsonb_build_object('error','not_allowed'); end if;
  insert into public.cf_order (item_id, unit_id, pos, updated_by) select i.id, i.unit_id, min(x.n)::int, v_name from unnest(p_ids) with ordinality x(id, n) join public.cf_items i on i.id = x.id group by i.id, i.unit_id
  on conflict (item_id) do update set pos = excluded.pos, unit_id = excluded.unit_id, updated_by = excluded.updated_by, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.wbg_cf_set_order(jsonb, text[]) from public, anon; grant execute on function public.wbg_cf_set_order(jsonb, text[]) to authenticated;

-- ---------- 2. daily reminder ----------
-- The working day before today (Addis Ababa time, Monday to Saturday).
create or replace function public.wbg_cf_last_workday() returns date language sql stable set search_path to 'public' as $$
  select d - case when extract(isodow from d) = 1 then 2 else 1 end from (select (now() at time zone 'Africa/Addis_Ababa')::date d) x $$;
-- Units that should report: they have cash data already, or someone of the unit may fill it in. Missing = no bank balance and no entry for the day.
create or replace function public.wbg_cf_missing(p_day date) returns table (unit_id text, unit_name text, last_day date) language sql stable security definer set search_path to 'public' as $$
  select u.id, u.name, (select max(d) from (select max(day) d from public.cf_bank b where b.unit_id = u.id union all select max(day) from public.cf_log l where l.unit_id = u.id and l.deleted_at is null) m)
  from public.units u where u.type = 'Business unit'
    and (exists (select 1 from public.cf_bank b where b.unit_id = u.id) or exists (select 1 from public.cf_log l where l.unit_id = u.id and l.deleted_at is null)
      or exists (select 1 from public.profiles p where p.unit_id = u.id and p.role <> 'super_admin' and p.status = 'active' and p.setup_done and public.wbg_can(public.wbg_auth_of(p.user_id), 'cash_write', u.id)))
    and not exists (select 1 from public.cf_bank b where b.unit_id = u.id and b.day = p_day) and not exists (select 1 from public.cf_log l where l.unit_id = u.id and l.day = p_day and l.deleted_at is null) $$;
-- Who can get it: Group Finance, the finance people of the units, the DCEO offices and the CSO. Only those who can see the unit's cash really get a message.
create or replace function public.wbg_cf_remind_people() returns table (uid uuid, name text, grp text, unit_id text, access boolean, skip boolean) language sql stable security definer set search_path to 'public' as $$
  select p.user_id, trim(p.full_name), case when p.unit_id = 'group-finance-function' then 'Group Finance' when p.unit_id in ('dceo','d-ceo','d-ceo-strategy-and-transformation') then 'DCEO' when p.departments ? 'CSO' then 'Group Strategy' else 'Unit finance' end,
    p.unit_id, public.wbg_can(public.wbg_auth_of(p.user_id), 'cash_view') or public.wbg_can(public.wbg_auth_of(p.user_id), 'cash_write'),
    coalesce((select s.value::jsonb->'skip' ? p.user_id::text from public.cf_settings s where s.id = 'cash_reminder'), false)
  from public.profiles p left join public.units u on u.id = p.unit_id
  where p.status = 'active' and p.setup_done and (p.unit_id in ('group-finance-function','dceo','d-ceo','d-ceo-strategy-and-transformation') or (p.unit_id = 'group-strategy-office' and p.departments ? 'CSO')
    or (u.type = 'Business unit' and p.role not in ('super_admin','gm') and exists (select 1 from jsonb_array_elements_text(coalesce(p.departments,'[]'::jsonb)) d where d ~* 'finan?ce'))) $$;
create or replace function public.wbg_cf_send_reminders() returns int language plpgsql security definer set search_path to 'public' as $$
declare v_day date := public.wbg_cf_last_workday(); v_n int := 0; r record; v_list text; v_ref text := 'cash-reminder|' || v_day; v_fill boolean;
begin
  if not coalesce((select (value::jsonb->>'on')::boolean from public.cf_settings where id = 'cash_reminder'), false) then return 0; end if;
  for r in select * from public.wbg_cf_remind_people() where access and not skip loop
    select string_agg('• ' || m.unit_name || case when m.last_day is null then ': nothing entered yet' else ': last entry ' || to_char(m.last_day, 'FMDD Mon YYYY') end, E'\n' order by m.unit_name),
      bool_or(public.wbg_can(public.wbg_auth_of(r.uid), 'cash_write', m.unit_id)) into v_list, v_fill
    from public.wbg_cf_missing(v_day) m where public.wbg_can(public.wbg_auth_of(r.uid), 'cash_view', m.unit_id) or public.wbg_can(public.wbg_auth_of(r.uid), 'cash_write', m.unit_id);
    if v_list is null or exists (select 1 from public.messages where to_uid = r.uid and link_ref = v_ref) then continue; end if;
    insert into public.messages (id, from_uid, from_name, to_uid, to_name, body, link_kind, link_ref, link_label)
    values (md5(random()::text || clock_timestamp()::text), '00000000-0000-0000-0000-000000000001', 'WBG Tracker', r.uid, r.name,
      'The cash flow of ' || to_char(v_day, 'FMDay FMDD Mon YYYY') || E' is not filled in:\n' || v_list || E'\n' || case when v_fill and r.grp in ('Group Finance','Unit finance') then 'Please add the payments, collections and bank balance in Cash flow > Enter data. If nothing moved that day, press “Fill in all banks” there and save.' else 'The finance people who fill it in got the same reminder.' end,
      'cash', v_ref, 'Cash flow');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
-- For the switch on the screen (super admins with cash access only)
create or replace function public.wbg_cf_reminder(p_auth jsonb, p_row jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a jsonb := public.wbg_auth(); v_day date := public.wbg_cf_last_workday();
begin
  if not coalesce(a->>'role' = 'super_admin', false) or not public.wbg_cf_write_any() then return jsonb_build_object('error','not_allowed'); end if;
  if p_row ? 'on' then
    insert into public.cf_settings (id, value, updated_by) values ('cash_reminder', jsonb_build_object('on', coalesce((p_row->>'on')::boolean, false), 'skip', case when jsonb_typeof(p_row->'skip') = 'array' then p_row->'skip' else '[]'::jsonb end)::text, trim(coalesce(a->>'name','')))
    on conflict (id) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'day', v_day, 'on', coalesce((select (value::jsonb->>'on')::boolean from public.cf_settings where id = 'cash_reminder'), false),
    'missing', coalesce((select jsonb_agg(jsonb_build_object('unit', unit_id, 'name', unit_name, 'last', last_day) order by unit_name) from public.wbg_cf_missing(v_day)), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', uid, 'name', name, 'grp', grp, 'unit', unit_id, 'access', access, 'skip', skip) order by grp, name) from public.wbg_cf_remind_people()), '[]'::jsonb));
end $$;
revoke all on function public.wbg_cf_last_workday(), public.wbg_cf_missing(date), public.wbg_cf_remind_people(), public.wbg_cf_send_reminders(), public.wbg_cf_reminder(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.wbg_cf_reminder(jsonb, jsonb) to authenticated;
-- 09:00 in Addis Ababa, Monday to Saturday. Does nothing while the switch is off.
select cron.schedule('wbg-cash-reminder', '0 6 * * 1-6', 'select public.wbg_cf_send_reminders()');
