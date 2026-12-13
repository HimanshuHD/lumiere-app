CREATE FUNCTION public.shared_catalog_feed_editions(p_identities text[])
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(array_agg(document.source_identity), ARRAY[]::text[])
  FROM public.documents AS document
  WHERE document.origin = 'catalog_import'
    AND document.visibility = 'shared'
    AND document.source_identity = ANY(p_identities)
    AND NOT EXISTS (
      SELECT 1 FROM catalog_moderation.editions AS edition
      WHERE edition.source_identity = document.source_identity AND edition.state IN ('blocked', 'unlisted')
    );
$$;

REVOKE ALL ON FUNCTION public.shared_catalog_feed_editions(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shared_catalog_feed_editions(text[]) TO service_role;
