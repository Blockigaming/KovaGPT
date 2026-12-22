# Applied database changes kept outside the replay set

These files record SQL that is already in the production database history
(project `mfbycmbjygcfkrsuepxf`). Do not apply them again, and do not move them
into `supabase/migrations/`.

## 20261102233035 scheduled_task_customer_limits (from PR #554)

Task counts: Free 2, Plus 5, Pro without a product count limit, including no
200-row total ceiling for Pro.

It is not in the replay set because
`20261104223100_kova_scheduled_task_active_plan_caps.sql` rewrites the same
expression in `public.mutate_scheduled_task` and raises
`scheduled_task_policy_source_mismatch` if this file runs first.

Known difference observed on 2026-12-05: production has this file's Pro total
ceiling bypass and did not have the retry-aware capacity comparison from
`20261104223100`; a database rebuilt from `supabase/migrations/` has the reverse.
`20261206014500_kova_scheduled_task_retry_cap.sql` adds the comparison to
production. The Pro total ceiling difference is still open.
