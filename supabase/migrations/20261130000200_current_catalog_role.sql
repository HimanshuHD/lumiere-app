CREATE FUNCTION public.current_catalog_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT CASE
    WHEN public.is_catalog_admin() THEN 'admin'
    WHEN EXISTS (SELECT 1 FROM public.catalog_moderator_access
                 WHERE user_id = auth.uid() AND enabled) THEN 'catalog_moderator'
    ELSE 'user'
  END;
$$;
REVOKE ALL ON FUNCTION public.current_catalog_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_catalog_role() TO authenticated;
