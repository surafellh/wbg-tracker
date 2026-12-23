-- Cash flow: (1) business units can be given their own cash sheet, and only their own; (2) every change is kept so a line can be traced.
-- Nobody gets access by running this. "Own unit" becomes a choice in Admin > Access; who gets it is decided there. Safe to run twice.

-- ---------- 1. "own unit" as a level ----------
update public.perm_caps set levels = 'none,own,all', label = 'See the cash flow', help = 'Own unit: only their own unit''s cash.' where cap = 'cash_view';
update public.perm_caps set levels = 'none,own,all', label = 'Fill in the cash flow', help = 'Own unit: fill in their own unit''s sheets (weekly plan, collections, payments, bank, receivable, payable). All: Group Finance.' where cap = 'cash_write';

create or replace function public.wbg_cf_write(p_unit text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when public.wbg_perm_on() then public.wbg_can(public.wbg_auth(), 'cash_write', coalesce(p_unit, ''))
    else coalesce(public.wbg_auth()->>'role' = 'super_admin' or public.wbg_auth()->>'unit' = 'group-finance-function', false) end $$;
-- whoever fills in a unit's sheet can also read it
create or replace function public.wbg_cf_read(p_unit text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when public.wbg_perm_on() then public.wbg_can(public.wbg_auth(), 'cash_view', coalesce(p_unit, '')) or public.wbg_can(public.wbg_auth(), 'cash_write', coalesce(p_unit, ''))
    else public.wbg_cf_any() end $$;
-- the shared lists (types, exchange rate): anyone with any cash access
create or replace function public.wbg_cf_any() returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when public.wbg_perm_on() then public.wbg_can(public.wbg_auth(), 'cash_view') or public.wbg_can(public.wbg_auth(), 'cash_write')
    else coalesce(public.wbg_auth()->>'role' = 'super_admin' or public.wbg_auth()->>'unit' = 'group-finance-function'
      or (public.wbg_auth()->>'rawRole' = 'executive' and public.wbg_auth()->>'title' = 'DCEO'), false) end $$;
-- the list of types is shared by every unit: only someone who may write for all units changes it
create or replace function public.wbg_cf_write_any() returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when public.wbg_perm_on() then public.wbg_cap_rank(public.wbg_auth(), 'cash_write') >= 3
    else coalesce(public.wbg_auth()->>'role' = 'super_admin' or public.wbg_auth()->>'unit' = 'group-finance-function', false) end $$;

-- ---------- 2. history ----------
create table if not exists public.cf_history (
  id bigint generated always as identity primary key, at timestamptz not null default clock_timestamp(), by_name text not null default '',
  unit_id text not null, tbl text not null, row_id text not null, item_id text, op text not null, src text not null default '', old_row jsonb, new_row jsonb
);
create index if not exists cf_history_item_idx on public.cf_history(item_id, id);
create index if not exists cf_history_row_idx on public.cf_history(row_id, id);
alter table public.cf_history enable row level security;
drop policy if exists "read" on public.cf_history; create policy "read" on public.cf_history for select to authenticated using (public.wbg_cf_read(unit_id));
revoke all on public.cf_history from anon, authenticated; grant select on public.cf_history to authenticated;

create or replace function public.wbg_cf_keep_history() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; r jsonb := coalesce(n, o);
  v_by text := coalesce(nullif(trim(public.wbg_auth()->>'name'), ''), r->>'updated_by', ''); v_src text := coalesce(current_setting('wbg.cf_src', true), ''); v_old text; v_new text;
begin
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'updated_by') = (n - 'updated_at' - 'updated_by') then return null; end if;
  if tg_table_name = 'cf_items' then v_new := r->>'id'; v_old := v_new;
  elsif tg_table_name = 'cf_log' then v_new := n->>'item_id'; v_old := o->>'item_id'; end if;
  insert into public.cf_history(by_name, unit_id, tbl, row_id, item_id, op, src, old_row, new_row) values (v_by, r->>'unit_id', tg_table_name, r->>'id', coalesce(v_new, v_old), tg_op, v_src, o, n);
  -- an entry moved from one line to another belongs to the story of both
  if v_new is not null and v_old is not null and v_new <> v_old then
    insert into public.cf_history(by_name, unit_id, tbl, row_id, item_id, op, src, old_row, new_row) values (v_by, r->>'unit_id', tg_table_name, r->>'id', v_old, tg_op, v_src, o, n);
  end if;
  return null;
end $$;
revoke all on function public.wbg_cf_keep_history() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['cf_items','cf_log','cf_bank','cf_week_lines'] loop
    execute format('drop trigger if exists cf_keep_history on public.%I', t);
    execute format('create trigger cf_keep_history after insert or update or delete on public.%I for each row execute function public.wbg_cf_keep_history()', t);
  end loop;
end $$;

-- the save functions note where a change came from (for example the name of the Excel file)
do $do$ declare f text; d text; n text; begin
  foreach f in array array['wbg_cf_save_item','wbg_cf_save_log','wbg_cf_save_bank'] loop
    d := pg_get_functiondef(format('public.%I(jsonb,jsonb)', f)::regprocedure);
    if d not like '%wbg.cf_src%' then
      n := regexp_replace(d, E'\nbegin\r?\n', E'\nbegin\n  perform set_config(''wbg.cf_src'', left(coalesce(p_row->>''src'',''''), 200), true);\n');
      if n = d then raise exception '%: begin not found', f; end if;
      execute n;
    end if;
  end loop;
end $do$;
