begin;

alter table public.enterprise_workspace_contracts
  drop constraint enterprise_workspace_contracts_seat_count_check,
  add constraint enterprise_workspace_contracts_seat_count_check check (seat_count between 1 and 100000);

alter table public.kova_enterprise_sales
  drop constraint kova_enterprise_sales_plan_check,
  add constraint kova_enterprise_sales_plan_check check (plan is null or (
    jsonb_typeof(plan)='object' and pg_column_size(plan)<=65536 and
    case when jsonb_typeof(plan->'seatCount')='number' then
      (plan->>'seatCount')::numeric between 1 and 100000
      and scale((plan->>'seatCount')::numeric)=0
    else false end
  ));

do $migration$
declare
  definition text := pg_get_functiondef('public.activate_enterprise_workspace(uuid,uuid,text,integer,jsonb,uuid,text,timestamptz)'::regprocedure);
  target constant text := 'p_seat_count not between 1 and 100';
begin
  if position(target in definition)=0 then
    raise exception 'enterprise_activation_seat_capacity_definition_changed';
  end if;
  execute replace(definition,target,'p_seat_count not between 1 and 100000');
end
$migration$;

commit;
