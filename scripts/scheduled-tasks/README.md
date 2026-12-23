# Scheduled execution on Supabase

Use the existing Supabase clock and the OpenAI Responses API. The optional Edge
worker runs the same claims, consent checks, connected reads, usage reservations,
settlement and retry logic as the website. One tick claims at most one task.
Simultaneous tasks can start late. Missed intervals are skipped.

## Offline verification

Run from the repository root with the locked dependencies installed.

```sh
node scripts/scheduled-tasks/build-edge.mjs
node --test tests/unit/scheduled-task-{edge,idle-gate,worker}.test.mjs tests/unit/scheduled-tasks-foundation.test.mjs
```

The build writes only to `artifacts/task-edge`. Tests simulate the network.
Neither command deploys, changes the clock, or spends API credit.

## Activation criteria

- Confirm that the existing project has enough **included** capacity for the
  function, database and transfer, with paid overages disabled. One minute
  clock means at most 44,640 scheduled invocations in a 31-day month before
  idle suppression. Include all other project traffic in the capacity check.
  Do not add an Azure job, run parallel schedulers, or enable paid hosting.
- Keep the existing approved web readiness configuration, the database policy,
  the interval migration and the idle gate in sync. Check that the current
  clock is the only active task trigger. If any prerequisite is missing, stop.
- Use the generated Supabase workdir for **only** the `scheduled-execution`
  function. Keep gateway JWT verification on. The project must support its
  legacy anon JWT and the built-in service-role environment. Store the anon
  JWT in Vault as `kova-clock-edge-anon`. Never send the service-role key as
  a clock header. Use a separate random secret of at least 32 bytes for
  `kova-clock-edge-task` in Vault and `SCHEDULED_TASK_SECRET` on the function.
  Do not reuse the web worker or email secret.
- Require explicit authorization before installing secrets or deploying.
  Set `KOVA_TEXT_PROVIDER=openai`, `OPENAI_API_KEY`, `KOVA_IP_HASH_SECRET` and
  `KOVA_TASK_POLICY_VERSION` in the worker environment. Match the approved
  generation switch, model, usage limits, connection keys and enabled event
  providers. Never copy Azure credentials. Review access by other functions
  in the project before adding any shared secrets.
- Verify the deployed runtime in isolation first. Confirm rejection of bad
  credentials, heartbeat freshness, per-plan timed results, usage settlement,
  retry and connected-source behavior. Confirm no Azure model or worker calls.
  Only after approval apply `edge-clock.sql` to replace the guarded task POST.
  It leaves the existing signed email request alone. Check HTTP receipts,
  task results, usage and email delivery before publishing availability.

No automatic fallback calls Azure. To stop processing, disable task execution
through the existing runtime policy. Only with separate approval to restore
web traffic, set `use_edge` to false in the operator script and run it before
reverting the idle gate. Existing schedules and run history remain in Postgres.
