CREATE FUNCTION public.get_my_catalog_import_allowance()
RETURNS TABLE (imported bigint, daily_limit integer, remaining bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF actor IS NULL OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Catalog import allowance requires an admitted account.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT usage.imported, policy.account_daily_imports,
    greatest(0, policy.account_daily_imports - usage.imported)
  FROM catalog_moderation.import_budget_policy AS policy
  CROSS JOIN (
    SELECT count(*) AS imported
    FROM catalog_moderation.import_reservations
    WHERE user_id = actor AND published_at > statement_timestamp() - interval '24 hours'
  ) AS usage
  WHERE policy.singleton;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_catalog_import_allowance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_catalog_import_allowance() TO authenticated;
