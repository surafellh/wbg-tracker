-- Cash flow: questions about a figure ("where did this money go?") and their answers, kept with the figure. Safe to run twice.
-- Nobody gets new access: whoever sees a unit's cash can ask and read; the people who fill in that unit's cash get a message and answer.
create table if not exists public.cf_notes (
  id text primary key default md5(random()::text || clock_timestamp()::text), unit_id text not null, topic text not null, title text not null default '', day date,
  kind text not null check (kind in ('ask','reply','close')), body text not null default '', by_name text not null default '', by_uid uuid, created_at timestamptz not null default clock_timestamp()
);
create index if not exists cf_notes_topic_idx on public.cf_notes(unit_id, topic, created_at);
alter table public.cf_notes enable row level security;
drop policy if exists "read" on public.cf_notes; create policy "read" on public.cf_notes for select to authenticated using (public.wbg_cf_read(unit_id));
revoke all on public.cf_notes from anon, authenticated; grant select on public.cf_notes to authenticated;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='cf_notes') then alter publication supabase_realtime add table public.cf_notes; end if;
end $$;

create or replace function public.wbg_cf_note(p_auth jsonb, p_row jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a jsonb := public.wbg_auth(); v_uid uuid := nullif(a->>'uid','')::uuid; v_name text := trim(coalesce(a->>'name','')); v_unit text := coalesce(p_row->>'unit',''); v_topic text := left(coalesce(p_row->>'topic',''), 300);
  v_kind text := coalesce(p_row->>'kind',''); v_body text := trim(coalesce(p_row->>'body','')); v_title text := left(trim(coalesce(p_row->>'title','')), 200); v_id text; r record;
begin
  if v_uid is null then return jsonb_build_object('error','not_signed_in'); end if;
  if v_unit = '' or v_topic = '' or v_kind not in ('ask','reply','close') or (v_kind <> 'close' and v_body = '') or length(v_body) > 2000 then return jsonb_build_object('error','bad_request'); end if;
  if not public.wbg_cf_read(v_unit) then return jsonb_build_object('error','not_allowed'); end if;
  if v_kind <> 'ask' and not exists (select 1 from public.cf_notes where unit_id = v_unit and topic = v_topic and kind = 'ask') then return jsonb_build_object('error','not_found'); end if;
  insert into public.cf_notes (unit_id, topic, title, day, kind, body, by_name, by_uid) values (v_unit, v_topic, v_title, nullif(p_row->>'day','')::date, v_kind, v_body, v_name, v_uid) returning id into v_id;
  if v_kind = 'close' then return jsonb_build_object('ok', true, 'id', v_id); end if;
  -- a question goes to the people who fill in this unit's cash, an answer to whoever asked
  for r in select p.user_id, trim(p.full_name) nm from public.profiles p where p.status = 'active' and p.setup_done and p.user_id <> v_uid and case when v_kind = 'ask'
      then p.role <> 'super_admin' and public.wbg_can(public.wbg_auth_of(p.user_id), 'cash_write', v_unit)
      else exists (select 1 from public.cf_notes n where n.unit_id = v_unit and n.topic = v_topic and n.kind = 'ask' and n.by_uid = p.user_id)
        and (public.wbg_can(public.wbg_auth_of(p.user_id), 'cash_view', v_unit) or public.wbg_can(public.wbg_auth_of(p.user_id), 'cash_write', v_unit)) end loop
    insert into public.messages (id, from_uid, from_name, to_uid, to_name, body)
    values (md5(random()::text || clock_timestamp()::text), v_uid, v_name, r.user_id, r.nm, case when v_kind = 'ask' then 'Cash flow question: ' else 'Cash flow answer: ' end || v_title || E'\n' || v_body || E'\n(Open Cash flow to ' || case when v_kind = 'ask' then 'answer.)' else 'read it.)' end);
  end loop;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.wbg_cf_note(jsonb, jsonb) from public, anon; grant execute on function public.wbg_cf_note(jsonb, jsonb) to authenticated;
