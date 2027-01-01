-- Apply once to the existing clock after verifying both lanes. Set
-- install_gate to false for rollback. No vault value is read or rewritten.
do $configure$
declare
  install_gate constant boolean := true;
  job_id bigint;
  body text;
  original constant text := $original$  perform net.http_post(
    url:='https://kovagpt.com/api/internal/scheduled-execution',
    body:='{}'::jsonb,
    headers:=jsonb_build_object('Authorization','Bearer '||scheduled_secret,
      'Content-Type','application/json'),timeout_milliseconds:=120000);$original$;
  guarded constant text := $guarded$  -- kova-task-wake-v1
  -- The existing five-minute readiness lease is renewed by the authenticated
  -- worker only. Retry at each tick until a real heartbeat is recorded.
  if not exists (
       select 1 from public.scheduled_task_runtime
       where id and enabled and heartbeat_at > now() - interval '150 seconds'
         and cardinality(enabled_event_providers) = 0
     ) or exists (
       select 1 from public.scheduled_tasks
       where status='scheduled' and automation_consent_at is not null
         and (trigger_mode='event' or coalesce(retry_after,next_run_at,run_at) <= now())
     ) or exists (
       select 1 from public.scheduled_tasks
       where status='running' and lease_expires_at <= now()
     ) then
  perform net.http_post(
    url:='https://kovagpt.com/api/internal/scheduled-execution',
    body:='{}'::jsonb,
    headers:=jsonb_build_object('Authorization','Bearer '||scheduled_secret,
      'Content-Type','application/json'),timeout_milliseconds:=120000);
  end if;$guarded$;
  old_fragment text := case when install_gate then original else guarded end;
  new_fragment text := case when install_gate then guarded else original end;
begin
  select jobid, command into strict job_id,body from cron.job
    where jobname='kova-worker-clock' and active and schedule='* * * * *';
  if (position('-- kova-task-wake-v1' in body)>0) = install_gate then
    if position(new_fragment in body)>0 then return; end if;
    raise exception 'unexpected_worker_clock_version';
  end if;
  if length(body)-length(replace(body,old_fragment,'')) <> length(old_fragment)
     or position('https://kovagpt.com/api/internal/email-dispatch' in body)=0 then
    raise exception 'unexpected_worker_clock_body';
  end if;
  perform cron.alter_job(job_id, command := replace(body,old_fragment,new_fragment));
end
$configure$;
