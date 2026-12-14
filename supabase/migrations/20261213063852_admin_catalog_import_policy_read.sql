-- Expose only the policy fields the Admin workspace needs from the private table.
CREATE FUNCTION public.get_admin_catalog_import_policy()
RETURNS TABLE (
  paused boolean,
  account_daily_imports integer,
  account_concurrency integer,
  global_concurrency integer,
  account_attempts integer,
  global_attempts integer,
  account_daily_bytes bigint,
  global_daily_bytes bigint,
  additional_storage_bytes bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_catalog_admin() OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT policy.paused, policy.account_daily_imports, policy.account_concurrency,
    policy.global_concurrency, policy.account_attempts, policy.global_attempts,
    policy.account_daily_bytes, policy.global_daily_bytes, policy.additional_storage_bytes
  FROM catalog_moderation.import_budget_policy AS policy
  WHERE policy.singleton;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_catalog_import_policy() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_admin_catalog_import_policy() TO authenticated;
