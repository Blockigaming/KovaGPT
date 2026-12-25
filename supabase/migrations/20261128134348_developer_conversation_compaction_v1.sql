-- Forward-only conversation pagination and explicit caller-supplied compaction.
-- No provider dispatch; original scope, expiry and revision fences are retained.
alter table public.developer_conversations_v1 drop constraint developer_conversations_v1_items_check;
alter table public.developer_conversations_v1 add constraint developer_conversations_v1_items_check
  check(jsonb_typeof(items)='array' and jsonb_array_length(items)<=200
    and jsonb_array_length(jsonb_path_query_array(items,'$[*] ? (@.deleted != true || !exists(@.deleted))'))<=100
    and octet_length(items::text)<=49152);

create or replace function public.manage_developer_conversations_v1(
  p_owner uuid,p_key uuid,p_project uuid,p_operation text,p_input jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  c public.developer_conversations_v1%rowtype;
  item jsonb;
  existing jsonb;
  target text;
  item_position integer;
  next_items jsonb;
  active_items jsonb;
  result jsonb;
  expected integer;
  page integer;
  prefix_ids jsonb;
  replay_ids jsonb;
  summary jsonb;
  n integer;
  active_count integer;
begin
  if p_owner is null then raise exception 'developer_owner_unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,20260903204500));
  if not kova_private.auth_user_exists(p_owner)
    or exists(select 1 from public.account_deletion_fences where user_id=p_owner)
    or exists(select 1 from public.banned_users where user_id=p_owner)
    or exists(select 1 from public.user_preferences where user_id=p_owner and coalesce((settings->>'lockdown_mode')::boolean,false))
  then raise exception 'developer_owner_unavailable' using errcode='42501'; end if;
  if p_key is null or p_project is null or not exists(
    select 1 from public.developer_billing_keys k
      join public.developer_account_owners a on a.account_id=k.account_id
      join public.developer_projects p on p.id=k.project_id and p.account_id=k.account_id
      join public.developer_credit_accounts acct on acct.id=k.account_id
    where k.id=p_key and p.id=p_project and a.owner_id=p_owner
      and k.enabled and k.revoked_at is null and k.expires_at>now()
      and ('chat'=any(k.capabilities) or 'streaming'=any(k.capabilities))
      and acct.suspended_at is null
  ) then raise exception 'developer_scope_required' using errcode='42501'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>65536
  then raise exception 'developer_conversation_invalid'; end if;
  delete from public.developer_conversations_v1 where owner_id=p_owner and expires_at<=now();

  if p_operation='list_page' then
    if p_input - 'page' <> '{}'::jsonb or jsonb_typeof(p_input->'page') is distinct from 'number'
      or coalesce(p_input->>'page','') !~ '^[01]$' then raise exception 'developer_conversation_invalid'; end if;
    page:=(p_input->>'page')::integer;
    select coalesce(jsonb_agg(to_jsonb(t)-'owner_id'-'items' order by t.created_at desc,t.id),'[]'::jsonb)
      into result from (select * from public.developer_conversations_v1
        where owner_id=p_owner and project_id=p_project order by created_at desc,id offset page*25 limit 26) t;
    return jsonb_build_object('object','list','data',case when jsonb_array_length(result)>25 then result-25 else result end,
      'page',page,'has_more',jsonb_array_length(result)>25);
  elsif p_operation='list' then
    select coalesce(jsonb_agg(to_jsonb(t)-'owner_id'-'items' order by t.updated_at desc,t.id),'[]'::jsonb)
      into result from public.developer_conversations_v1 t
      where t.owner_id=p_owner and t.project_id=p_project;
    return jsonb_build_object('object','list','data',result);
  end if;
  if coalesce(p_input->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  then raise exception 'developer_conversation_invalid'; end if;
  select * into c from public.developer_conversations_v1
    where project_id=p_project and id=(p_input->>'id')::uuid and owner_id=p_owner for update;
  if p_operation='create' then
    if jsonb_typeof(p_input->'title') is distinct from 'string'
      or octet_length(btrim(p_input->>'title')) not between 1 and 160
    then raise exception 'developer_conversation_invalid'; end if;
    if found then
      if c.title<>btrim(p_input->>'title') then raise exception 'developer_conversation_conflict'; end if;
    else
      if (select count(*) from public.developer_conversations_v1 where owner_id=p_owner)>=50
      then raise exception 'developer_conversation_quota_exceeded'; end if;
      insert into public.developer_conversations_v1(project_id,id,owner_id,title)
        values(p_project,(p_input->>'id')::uuid,p_owner,btrim(p_input->>'title')) returning * into c;
    end if;
  elsif not found then
    raise exception 'developer_conversation_not_found';
  elsif p_operation='delete' then
    delete from public.developer_conversations_v1 where project_id=p_project and id=c.id and owner_id=p_owner;
    return jsonb_build_object('id',c.id,'deleted',true);
  elsif p_operation='get_page' then
    if p_input - 'id' - 'page' - 'revision' <> '{}'::jsonb
      or jsonb_typeof(p_input->'page') is distinct from 'number' or coalesce(p_input->>'page','') !~ '^[0-3]$'
      or jsonb_typeof(p_input->'revision') is distinct from 'number' or coalesce(p_input->>'revision','') !~ '^(0|[1-9][0-9]{0,2})$'
      or (p_input->>'revision')::integer>200 then raise exception 'developer_conversation_invalid'; end if;
    if c.revision<>(p_input->>'revision')::integer then raise exception 'developer_conversation_conflict'; end if;
    page:=(p_input->>'page')::integer;
    select coalesce(jsonb_agg(elem order by ord),'[]'::jsonb) into result from (
      select elem,ord from jsonb_array_elements(c.items) with ordinality as a(elem,ord)
        where not (elem @> '{"deleted":true}'::jsonb) order by ord offset page*25 limit 26
    ) a;
    return jsonb_build_object('object','conversation.items','conversation_id',c.id,'revision',c.revision,
      'data',case when jsonb_array_length(result)>25 then result-25 else result end,
      'page',page,'has_more',jsonb_array_length(result)>25);
  elsif p_operation='compact' then
    -- No hidden inference: replace an exact oldest active prefix with caller-supplied text.
    if p_input - 'id' - 'expected_revision' - 'item_ids' - 'summary' <> '{}'::jsonb
      or jsonb_typeof(p_input->'expected_revision') is distinct from 'number'
      or coalesce(p_input->>'expected_revision','') !~ '^(0|[1-9][0-9]{0,2})$'
      or (p_input->>'expected_revision')::integer>200
      or jsonb_typeof(p_input->'item_ids') is distinct from 'array'
      or jsonb_array_length(p_input->'item_ids') not between 2 and 25
      or jsonb_typeof(p_input->'summary') is distinct from 'object'
      or (p_input->'summary') - 'id' - 'content' <> '{}'::jsonb
      or jsonb_typeof(p_input->'summary'->'id') is distinct from 'string'
      or coalesce(p_input->'summary'->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or jsonb_typeof(p_input->'summary'->'content') is distinct from 'string'
      or octet_length(p_input->'summary'->>'content') not between 1 and 8192
      or length(btrim(p_input->'summary'->>'content'))=0
    then raise exception 'developer_conversation_invalid'; end if;
    expected:=(p_input->>'expected_revision')::integer;
    target:=p_input->'summary'->>'id';
    summary:=p_input->'summary'||jsonb_build_object('role','assistant');
    n:=jsonb_array_length(p_input->'item_ids');
    if exists(select 1 from jsonb_array_elements(p_input->'item_ids') as a(elem)
      where jsonb_typeof(elem)<>'string' or (elem #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or elem #>> '{}' = target)
      or (select count(distinct elem) from jsonb_array_elements(p_input->'item_ids') a(elem))<>n
    then raise exception 'developer_conversation_invalid'; end if;
    select elem into existing from jsonb_array_elements(c.items) a(elem) where elem->>'id'=target;
    if existing is not null then
      select coalesce(jsonb_agg(elem->'id' order by ord),'[]'::jsonb) into replay_ids
        from jsonb_array_elements(c.items) with ordinality a(elem,ord)
        where elem->>'compacted_by'=target and elem->'compaction_revision'=to_jsonb(expected);
      if existing<>summary or replay_ids<>p_input->'item_ids' then raise exception 'developer_conversation_conflict'; end if;
    else
      if c.revision<>expected then raise exception 'developer_conversation_conflict'; end if;
      select coalesce(jsonb_agg(elem->'id' order by ord),'[]'::jsonb) into prefix_ids from (
        select elem,ord from jsonb_array_elements(c.items) with ordinality a(elem,ord)
        where not (elem @> '{"deleted":true}'::jsonb) order by ord limit n
      ) a;
      if prefix_ids<>p_input->'item_ids' then raise exception 'developer_conversation_conflict'; end if;
      if c.revision>=200 or jsonb_array_length(c.items)>=200 then raise exception 'developer_conversation_quota_exceeded'; end if;
      -- Tombstones preserve ID and retry fences, never compacted text. Insert the
      -- summary in the first removed position and keep every newer message in order.
      next_items:='[]'::jsonb;
      for item in select elem from jsonb_array_elements(c.items) a(elem) loop
        if item->>'id'=p_input->'item_ids'->>0 then next_items:=next_items||jsonb_build_array(summary); end if;
        if p_input->'item_ids' ? (item->>'id') then
          next_items:=next_items||jsonb_build_array(jsonb_build_object('id',item->>'id','deleted',true,'compacted_by',target,'compaction_revision',expected));
        else next_items:=next_items||jsonb_build_array(item); end if;
      end loop;
      if octet_length(next_items::text)>49152 then raise exception 'developer_conversation_quota_exceeded'; end if;
      update public.developer_conversations_v1 set items=next_items,revision=revision+1,updated_at=clock_timestamp()
        where project_id=p_project and id=c.id and owner_id=p_owner returning * into c;
    end if;
    return jsonb_build_object('object','conversation.item','conversation_id',c.id,'revision',c.revision,'item',summary);
  elsif p_operation in ('append','remove','get_item') then
    item:=p_input->'item';
    target:=case when p_operation='append' then item->>'id' else p_input->>'item_id' end;
    if coalesce(target,'') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then raise exception 'developer_conversation_invalid'; end if;
    select elem,(ord-1)::integer into existing,item_position
      from jsonb_array_elements(c.items) with ordinality as a(elem,ord)
      where elem->>'id'=target;
    if p_operation='get_item' then
      if existing is null or existing @> '{"deleted":true}'::jsonb
      then raise exception 'developer_conversation_not_found'; end if;
      return jsonb_build_object('object','conversation.item','conversation_id',c.id,'revision',c.revision,'item',existing);
    end if;
    if p_operation='append' then
      if jsonb_typeof(item) is distinct from 'object'
        or item - 'id' - 'role' - 'content' <> '{}'::jsonb
        or coalesce(item->>'role','') not in ('user','assistant','developer','system')
        or jsonb_typeof(item->'content') is distinct from 'string'
        or octet_length(item->>'content') not between 1 and 8192
        or length(btrim(item->>'content'))=0
      then raise exception 'developer_conversation_invalid'; end if;
      if existing is not null then
        if existing<>item then raise exception 'developer_conversation_conflict'; end if;
        -- Stable item IDs make retries safe even after later successful appends.
        return jsonb_build_object('object','conversation.item','conversation_id',c.id,'revision',c.revision,'item',existing);
      end if;
      select count(*) into active_count from jsonb_array_elements(c.items) a(elem)
        where not (elem @> '{"deleted":true}'::jsonb);
      if jsonb_array_length(c.items)>=200 or active_count>=100 then raise exception 'developer_conversation_quota_exceeded'; end if;
      next_items:=c.items||jsonb_build_array(item);
    else
      if existing is null then raise exception 'developer_conversation_not_found'; end if;
      if existing @> '{"deleted":true}'::jsonb then
        return jsonb_build_object('conversation_id',c.id,'revision',c.revision,'id',target,'deleted',true);
      end if;
      -- Keep only the identifier as a retry fence; erase removed message content.
      next_items:=jsonb_set(c.items,array[item_position::text],jsonb_build_object('id',target,'deleted',true));
    end if;
    if jsonb_typeof(p_input->'expected_revision') is distinct from 'number'
      or (p_input->>'expected_revision')::numeric<>trunc((p_input->>'expected_revision')::numeric)
      or (p_input->>'expected_revision')::numeric not between 0 and 200
    then raise exception 'developer_conversation_invalid'; end if;
    expected:=(p_input->>'expected_revision')::integer;
    if c.revision<>expected then raise exception 'developer_conversation_conflict'; end if;
    if octet_length(next_items::text)>49152 or c.revision>=200
    then raise exception 'developer_conversation_quota_exceeded'; end if;
    update public.developer_conversations_v1 set items=next_items,revision=revision+1,updated_at=clock_timestamp()
      where project_id=p_project and id=c.id and owner_id=p_owner returning * into c;
    if p_operation='remove' then
      return jsonb_build_object('conversation_id',c.id,'revision',c.revision,'id',target,'deleted',true);
    end if;
    return jsonb_build_object('object','conversation.item','conversation_id',c.id,'revision',c.revision,'item',item);
  elsif p_operation<>'get' then
    raise exception 'developer_operation_invalid';
  end if;
  select coalesce(jsonb_agg(elem order by ord),'[]'::jsonb) into active_items
    from jsonb_array_elements(c.items) with ordinality as a(elem,ord)
    where not (elem @> '{"deleted":true}'::jsonb);
  return jsonb_build_object('object','conversation','items',active_items)||(to_jsonb(c)-'owner_id'-'items');
end $$;
