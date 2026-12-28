-- Hosted Supabase grants anon directly on new public functions.
-- Keep the public wrapper consistent with the authenticated implementation.
revoke execute on function public.service_action(text,jsonb) from anon;
