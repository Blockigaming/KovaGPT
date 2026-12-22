-- Retrying a failed task adds an active task that the capacity count does not
-- yet include, so a Free or Plus account at its limit could retry one more.
-- Production received the current limits without the retry-aware comparison
-- from 20261104223100; databases built from this directory already have it.
do $$
declare
  routine regprocedure := 'public.mutate_scheduled_task(uuid,uuid,uuid,bigint,text,jsonb,text)';
  definition text := pg_get_functiondef(routine);
  updated text;
  retry_aware constant text := ') + (case when p_action=''retry'' then 1 else 0 end) > cap then raise exception ''task_capacity''';
begin
  if strpos(definition, 'p_action=''retry'' then 1 else 0 end) > cap') > 0 then
    return;
  end if;
  updated := replace(definition, ')>cap then raise exception ''task_capacity''', retry_aware);
  if updated = definition then
    raise exception 'scheduled_task_retry_cap_source_mismatch';
  end if;
  execute updated;
end
$$;
