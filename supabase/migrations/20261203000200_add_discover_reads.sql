-- The curated collection and general discovery share the same visibility rules.
CREATE INDEX documents_discover_order_idx ON public.documents (
  (coalesce(created_at, '-infinity'::timestamptz)) DESC, id DESC
) WHERE visibility = 'shared' AND origin IN ('demo', 'catalog_import', 'user_upload');

CREATE VIEW catalog_moderation.discover_books AS
SELECT candidate.id, candidate.title, candidate.author, c.slug AS category_slug,
       c.label AS category, candidate.cover_url, candidate.reading_time, candidate.summary,
       candidate.origin, candidate.file_format, coalesce(d.created_at, '-infinity'::timestamptz) AS created_at, d.uploaded_by
FROM catalog_moderation.featured_pick_candidates AS candidate
JOIN public.documents AS d ON d.id = candidate.id
JOIN catalog_moderation.book_categories AS c ON c.id = d.category_id;

REVOKE ALL ON catalog_moderation.discover_books FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.list_discover_books(
  p_search text DEFAULT '',
  p_category text DEFAULT '',
  p_origin text DEFAULT '',
  p_format text DEFAULT '',
  p_before_created_at timestamptz DEFAULT NULL,
  p_before_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid, title text, author text, category text, cover_url text,
  reading_time integer, origin text, file_format text, created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT d.id, d.title, d.author, d.category, d.cover_url,
         d.reading_time, d.origin, d.file_format, d.created_at
  FROM catalog_moderation.discover_books AS d
  CROSS JOIN LATERAL (
    SELECT pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(p_search), 100)) AS search
  ) AS filter
  WHERE auth.uid() IS NOT NULL AND public.pilot_access_allowed()
    AND (p_category = '' OR d.category_slug = p_category)
    AND (p_origin = '' OR d.origin = p_origin)
    AND (p_format = '' OR d.file_format = p_format)
    AND (filter.search = ''
      OR pg_catalog.strpos(pg_catalog.lower(d.title), filter.search) > 0
      OR pg_catalog.strpos(pg_catalog.lower(d.author), filter.search) > 0)
    AND ((p_before_created_at IS NULL AND p_before_id IS NULL)
      OR (d.created_at, d.id) < (p_before_created_at, p_before_id))
  ORDER BY d.created_at DESC NULLS LAST, d.id DESC
  LIMIT 17;
$$;

CREATE FUNCTION public.get_discover_book(p_id uuid)
RETURNS TABLE (
  id uuid, title text, author text, category text, cover_url text,
  reading_time integer, origin text, file_format text, summary text,
  can_save boolean, is_saved boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT d.id, d.title, d.author, d.category, d.cover_url, d.reading_time,
         d.origin, d.file_format, d.summary,
         (d.origin = 'catalog_import' OR
           (d.origin = 'user_upload' AND d.uploaded_by IS NOT NULL AND d.uploaded_by <> auth.uid())),
         EXISTS (
           SELECT 1 FROM public.document_library_memberships AS membership
           WHERE membership.user_id = auth.uid() AND membership.document_id = d.id
         )
  FROM catalog_moderation.discover_books AS d
  WHERE d.id = p_id AND auth.uid() IS NOT NULL AND public.pilot_access_allowed();
$$;

REVOKE ALL ON FUNCTION public.list_discover_books(text, text, text, text, timestamptz, uuid),
  public.get_discover_book(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_discover_books(text, text, text, text, timestamptz, uuid),
  public.get_discover_book(uuid) TO authenticated;
