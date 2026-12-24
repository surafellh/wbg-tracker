-- Cash flow: the order of the lines in the weekly plan, moved up and down by the people who fill it in. Safe to run twice.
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
