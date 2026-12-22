-- Upgrade 37: in a business unit, a department head or director sees and changes only their own department(s).
-- * Applies to role 'manager' (department head) and 'director' whose own unit is a "Business unit" and who have at least one department on their profile.
--   No department on the profile = unchanged. A personal rule "See plans: All" (Admin > Access) switches it off for that person.
-- * Plans are then read only through wbg_read_plans (tasks filtered). Unit notes (wins, blockers, asks) stay visible.
-- * Saving (including an approval) never removes or changes other departments' tasks.
-- * Saved older copies of the plan and other departments' change requests are hidden from them.
-- Deploy the app first, then run this. Safe to run more than once.

create or replace function public.wbg_dept_only(a jsonb, p_unit text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(a->>'unit','') = p_unit
     and (a->>'role' = 'manager' or a->>'rawRole' = 'director')
     and jsonb_array_length(coalesce(a->'departments','[]'::jsonb)) > 0
     and exists (select 1 from public.units u where u.id = p_unit and u.type = 'Business unit')
     and not exists (select 1 from public.perm_grants g where g.kind = 'user' and g.cap = 'read_plans' and g.value = 'all' and g.subject = a->>'uid')
$$;
grant execute on function public.wbg_dept_only(jsonb, text) to authenticated;

do $do$
declare d text; n text;
begin
  -- read: filter tasks for department-only people, like for employees
  d := pg_get_functiondef('public.wbg_read_plans(date,date)'::regprocedure);
  if d not like '%wbg_dept_only%' then
    n := replace(d, $q$'tasks', case when a->>'role' = 'staff' then$q$, $q$'tasks', case when a->>'role' = 'staff' or public.wbg_dept_only(a, p.unit_id) then$q$);
    if n = d then raise exception 'wbg_read_plans: marker not found'; end if;
    execute n;
  end if;
  -- edit_dept: never outside their own departments
  d := pg_get_functiondef('public.wbg_dept_ok(jsonb,text,text)'::regprocedure);
  if d not like '%wbg_dept_only%' then
    n := replace(d, $q$select case when public.wbg_perm_on()$q$, $q$select case when public.wbg_dept_only(a, p_unit) and not (coalesce(a->'departments','[]'::jsonb) ? coalesce(p_dept,'')) then false
  when public.wbg_perm_on()$q$);
    if n = d then raise exception 'wbg_dept_ok: marker not found'; end if;
    execute n;
  end if;
  -- save: a director keeps full editing inside their departments; everything else in the plan stays as it was
  d := pg_get_functiondef('public.wbg_save_plan(jsonb,jsonb,timestamptz,boolean,jsonb)'::regprocedure);
  if d not like '%wbg_dept_only%' then
    n := replace(d, $q$  if not v_full then v_final := public.wbg__guard_task_marks($q$, $q$  if v_full and public.wbg_dept_only(p_auth, v_unit) then
    select coalesce(jsonb_agg(t), '[]'::jsonb) into v_final from jsonb_array_elements(coalesce(v_old.tasks,'[]'::jsonb)) t
      where not (p_auth->'departments' ? coalesce(t->>'dept',''));
    if exists (select 1 from jsonb_array_elements(v_new) x where not (p_auth->'departments' ? coalesce(x->>'dept',''))
                 and not exists (select 1 from jsonb_array_elements(v_final) k where k->>'id' = x->>'id')) then
      return jsonb_build_object('error','not_allowed_dept');
    end if;
    v_final := v_final || coalesce((select jsonb_agg(x) from jsonb_array_elements(v_new) x
      where not exists (select 1 from jsonb_array_elements(v_final) k where k->>'id' = x->>'id')), '[]'::jsonb);
  end if;

  if not v_full then v_final := public.wbg__guard_task_marks($q$);
    if n = d then raise exception 'wbg_save_plan: marker not found'; end if;
    execute n;
  end if;
  -- tell the app
  d := pg_get_functiondef('public.wbg_me()'::regprocedure);
  if d not like '%wbg_dept_only%' then
    n := replace(d, $q$'permMode',$q$, $q$'deptOnly', public.wbg_dept_only(public.wbg_auth(), p.unit_id), 'permMode',$q$);
    if n = d then raise exception 'wbg_me: marker not found'; end if;
    execute n;
  end if;
end $do$;

-- direct table access (the app uses wbg_read_plans for these people)
alter policy read on public.plans using (public.wbg_unit_read(unit_id) and not public.wbg_dept_only(public.wbg_auth(), unit_id));
alter policy read on public.row_history using (
  public.wbg_unit_read(case when tbl = 'plans' then old_row ->> 'unit_id' else row_id end)
  and not (tbl = 'plans' and public.wbg_dept_only(public.wbg_auth(), old_row ->> 'unit_id')));
alter policy read on public.change_requests using (
  public.wbg_unit_read(unit_id)
  and (not public.wbg_dept_only(public.wbg_auth(), unit_id) or coalesce(dept,'') = ''
       or exists (select 1 from unnest(string_to_array(dept, ',')) x where public.wbg_auth()->'departments' ? trim(x))));
