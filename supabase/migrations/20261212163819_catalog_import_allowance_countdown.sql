DROP FUNCTION public.get_my_catalog_import_allowance();

CREATE FUNCTION public.get_my_catalog_import_allowance()
RETURNS TABLE (imported bigint, daily_limit integer, remaining bigint, retry_after_seconds integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  moment timestamptz := statement_timestamp();
  cutoff timestamptz := moment - interval '24 hours';
  allowance integer;
  published_count bigint;
  next_slot timestamptz;
BEGIN
  IF actor IS NULL OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Catalog import allowance requires an admitted account.' USING ERRCODE = '42501';
  END IF;

  SELECT policy.account_daily_imports INTO STRICT allowance
  FROM catalog_moderation.import_budget_policy AS policy WHERE policy.singleton;

  SELECT count(*) INTO published_count FROM catalog_moderation.import_reservations
  WHERE user_id = actor AND published_at > cutoff;

  IF published_count >= allowance THEN
    -- If the limit was lowered, several earlier imports may need to expire first.
    SELECT published_at + interval '24 hours' INTO next_slot
    FROM catalog_moderation.import_reservations
    WHERE user_id = actor AND published_at > cutoff
    ORDER BY published_at DESC OFFSET (allowance - 1) LIMIT 1;
  END IF;

  RETURN QUERY SELECT published_count, allowance, greatest(0, allowance - published_count),
    ceil(extract(epoch FROM next_slot - moment))::integer;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_catalog_import_allowance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_catalog_import_allowance() TO authenticated;
