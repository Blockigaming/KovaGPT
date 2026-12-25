-- Optional operator cutover AFTER validating the Edge worker. Not a migration.
-- Only the scheduled POST inside the existing idle gate changes. This creates
-- no jobs, writes no secrets and never automatically retries against Azure.
do $configure$
declare
  use_edge constant boolean := true;
  job_id bigint;
  body text;
  web constant text := $web$  perform net.http_post(
    url:='https://kovagpt.com/api/internal/scheduled-execution',
    body:='{}'::jsonb,
    headers:=jsonb_build_object('Authorization','Bearer '||scheduled_secret,
      'Content-Type','application/json'),timeout_milliseconds:=120000);$web$;
  edge constant text := $edge$  perform net.http_post(
    url:='https://mfbycmbjygcfkrsuepxf.supabase.co/functions/v1/scheduled-execution',
    body:='{}'::jsonb,
    headers:=jsonb_build_object('Authorization','Bearer '||gateway.decrypted_secret,
      'x-kova-task-secret',worker.decrypted_secret,
      'Content-Type','application/json'),timeout_milliseconds:=120000)
    from vault.decrypted_secrets gateway, vault.decrypted_secrets worker
    where gateway.name='kova-clock-edge-anon' and worker.name='kova-clock-edge-task'
      and length(worker.decrypted_secret)>=32 and length(gateway.decrypted_secret)>=32
      and worker.decrypted_secret !~ E'[\\r\\n]' and gateway.decrypted_secret !~ E'[\\r\\n]';$edge$;
  prior text := case when use_edge then web else edge end;
  replacement text := case when use_edge then edge else web end;
begin
  select jobid,command into strict job_id,body from cron.job
    where jobname='kova-worker-clock' and active and schedule='* * * * *';
  if position('-- kova-task-wake-v1' in body)=0 or
     position('https://kovagpt.com/api/internal/email-dispatch' in body)=0 or
     length(body)-length(replace(body,'/scheduled-execution',''))<>length('/scheduled-execution') then
    raise exception 'unexpected_worker_clock_body';
  end if;
  if position(replacement in body)>0 then return; end if;
  if position(prior in body)=0 then raise exception 'unexpected_worker_clock_body'; end if;
  if use_edge and to_regprocedure('kova_private.task_repeat_allowed(text,text)') is null then
    raise exception 'task_interval_migration_missing';
  end if;
  if use_edge and (select count(distinct name) from vault.decrypted_secrets
    where name in ('kova-clock-edge-anon','kova-clock-edge-task')
      and length(decrypted_secret)>=32 and decrypted_secret !~ E'[\\r\\n]')<>2 then
    raise exception 'edge_clock_credentials_missing';
  end if;
  perform cron.alter_job(job_id, command := replace(body,prior,replacement));
end
$configure$;
