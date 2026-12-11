-- Only eligible editions supply cover metadata, including in the saved selection.
DROP FUNCTION public.list_discover_featured_pick_options(text);

CREATE FUNCTION public.list_discover_featured_pick_options(p_search text DEFAULT '')
RETURNS TABLE (id uuid, title text, author text, pick_position integer, eligible boolean,
  cover_url text, cover_storage_path text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_catalog_admin() OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Catalog administrator access is required.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT pick.document_id, d.title, d.author, pick.position, d.id IS NOT NULL, d.cover_url, document.cover_storage_path
    FROM catalog_moderation.featured_picks AS pick
    LEFT JOIN catalog_moderation.featured_pick_candidates AS d ON d.id = pick.document_id
    LEFT JOIN public.documents AS document ON document.id = d.id
    ORDER BY pick.position;
  RETURN QUERY
    SELECT d.id, d.title, d.author, NULL::integer, true, d.cover_url, document.cover_storage_path
    FROM catalog_moderation.featured_pick_candidates AS d
    JOIN public.documents AS document ON document.id = d.id
    WHERE NOT EXISTS (
      SELECT 1 FROM catalog_moderation.featured_picks AS pick WHERE pick.document_id = d.id
    )
      AND (
        pg_catalog.strpos(pg_catalog.lower(d.title), pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(p_search), 100))) > 0
        OR pg_catalog.strpos(pg_catalog.lower(d.author), pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(p_search), 100))) > 0
      )
    ORDER BY d.title, d.id
    LIMIT 30;
END;
$$;

REVOKE ALL ON FUNCTION public.list_discover_featured_pick_options(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_discover_featured_pick_options(text) TO authenticated;
