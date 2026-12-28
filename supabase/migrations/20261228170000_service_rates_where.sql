-- Patch only the rates branch, preserving the delivery wrapper and existing grants.
do $migration$
declare
  definition text := pg_get_functiondef('tagit_private.service_action_base(text,jsonb)'::regprocedure);
  original text := $old$verification=(p->>'verification')::numeric;$old$;
  replacement text := $new$verification=(p->>'verification')::numeric
 where singleton is true;
 if not found then raise exception 'Service pricing settings are missing'; end if;$new$;
begin
  if strpos(definition, replacement) > 0 then return; end if;
  if array_length(string_to_array(definition, original), 1) is distinct from 2
     or strpos(definition, 'update express_service_settings set commission=') = 0 then
    raise exception 'Unexpected service pricing function. Review the deployed definition.';
  end if;
  execute replace(definition, original, replacement);
end
$migration$;
