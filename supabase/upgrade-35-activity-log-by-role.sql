-- Upgrade 35: the Activity log is role based.
-- Before: the Activity log followed "See plans and progress" (read_plans). Anyone given "all" on plans (for example Group Marketing,
--         which fetches marketing activities from other units) also saw every unit's activity log, and entries with no unit
--         (people and role changes) were visible to everyone.
-- Now:    its own setting "See the activity log" in Admin > Access rules (none / own / all).
--         Defaults: Group Strategy and CEO / DCEO see all; chiefs, directors, GMs, planning heads and department heads see their own unit only.
--         People and role changes (action "user") are visible to Group Strategy only, and cannot be edited or undone from the log.
--         Reading plans is unchanged, so Group Marketing still sees other units' plans.
-- Safe to run more than once.

insert into public.perm_caps (cap, grp, label, help, levels, sort) values
 ('read_activity','See','See the activity log','Who changed what, and when. "All" = every unit; "Own" = only their own unit. People and role changes are always for Group Strategy only.','none,own,all',11)
on conflict do nothing;

insert into public.perm_default_grants (kind, subject, cap, value) values
 ('role','super_admin','read_activity','all'),('role','executive','read_activity','all'),
 ('role','leader','read_activity','own'),('role','planning','read_activity','own'),('role','manager','read_activity','own')
on conflict do nothing;

insert into public.perm_grants (kind, subject, cap, value) values
 ('role','super_admin','read_activity','all'),('role','executive','read_activity','all'),
 ('role','leader','read_activity','own'),('role','planning','read_activity','own'),('role','manager','read_activity','own')
on conflict do nothing;

create or replace function public.wbg_activity_read(p_unit text, p_action text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare a jsonb := public.wbg_auth(); r int;
begin
  if coalesce(a->>'role','') = '' then return false; end if;
  if p_action = 'user' then return public.wbg_perm_admin(a); end if;   -- people and role changes: Group Strategy only
  if public.wbg_perm_on() then r := public.wbg_cap_rank(a, 'read_activity');
  else r := case when a->>'role' in ('super_admin','executive') then 3 when a->>'role' in ('leader','planning','manager') then 2 else 0 end; end if;
  if r >= 3 then return true; end if;
  return r = 2 and coalesce(p_unit,'') <> '' and p_unit = coalesce(a->>'unit','');
end $$;

drop policy if exists "read" on public.activity;
create policy "read" on public.activity for select to authenticated using (public.wbg_activity_read(unit_id, action));
