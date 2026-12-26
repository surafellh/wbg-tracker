-- Upgrade 44 (26 Dec 2026): a department head's save could replace the whole unit plan with only the tasks that head sees.
-- Cause: v_apply was NULL (not false) when wbg.apply_approved was never set on the connection, so the "keep other departments" step was skipped.
-- Safe to run again: it stops without changing anything if the line is already fixed.
do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.wbg_save_plan(jsonb,jsonb,timestamptz,boolean,jsonb)'::regprocedure) into d;
  if position('v_apply boolean := coalesce(current_setting(' in d) > 0 then return; end if;
  n := replace(d, 'v_apply boolean := current_setting(''wbg.apply_approved'', true) = ''1'';',
                  'v_apply boolean := coalesce(current_setting(''wbg.apply_approved'', true), '''') = ''1'';');
  if n = d then raise exception 'save rule line not found, nothing changed'; end if;
  execute n;
end $$;
