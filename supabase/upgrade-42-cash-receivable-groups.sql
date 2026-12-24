-- Cash flow: groups of receivables (A Not collectable, B Goods in transit, C In stock, D Invoiced, E Maintenance and advance collection),
-- set by hand by the people who fill in the unit's cash. Changes no amount. Safe to run twice.
create table if not exists public.cf_groups (item_id text primary key, unit_id text not null, grp text not null default '', updated_by text not null default '', updated_at timestamptz not null default now());
alter table public.cf_groups enable row level security;
drop policy if exists "read" on public.cf_groups; create policy "read" on public.cf_groups for select to authenticated using (public.wbg_cf_read(unit_id));
revoke all on public.cf_groups from anon, authenticated; grant select on public.cf_groups to authenticated;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='cf_groups') then alter publication supabase_realtime add table public.cf_groups; end if;
end $$;
create or replace function public.wbg_cf_set_group(p_auth jsonb, p_ids text[], p_grp text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_name text := trim(coalesce(public.wbg_auth()->>'name',''));
begin
  if coalesce(array_length(p_ids, 1), 0) not between 1 and 1000 or coalesce(p_grp,'') not in ('','A','B','C','D','E') then return jsonb_build_object('error','bad_request'); end if;
  if exists (select 1 from (select distinct unit_id from public.cf_items where id = any(p_ids)) u where not public.wbg_cf_write(u.unit_id)) then return jsonb_build_object('error','not_allowed'); end if;
  insert into public.cf_groups (item_id, unit_id, grp, updated_by) select i.id, i.unit_id, coalesce(p_grp,''), v_name from public.cf_items i where i.id = any(p_ids) and i.kind = 'in'
  on conflict (item_id) do update set grp = excluded.grp, unit_id = excluded.unit_id, updated_by = excluded.updated_by, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.wbg_cf_set_group(jsonb, text[], text) from public, anon; grant execute on function public.wbg_cf_set_group(jsonb, text[], text) to authenticated;
