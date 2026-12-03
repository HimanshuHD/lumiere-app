-- Keep the original Discover RPC contracts compatible with deployed clients.
CREATE FUNCTION public.list_discover_home_rails()
RETURNS TABLE (
  rail_key text, rail_title text, id uuid, title text, author text, category text,
  cover_url text, reading_time integer, origin text, file_format text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH eligible AS MATERIALIZED (
    SELECT d.id, d.title, d.author, d.category, d.category_slug, d.cover_url,
           d.reading_time, d.origin, d.file_format, d.created_at
    FROM catalog_moderation.discover_books AS d
    WHERE auth.uid() IS NOT NULL AND public.pilot_access_allowed()
  ),
  popular AS (
    SELECT c.slug, c.label, count(*) AS book_count
    FROM catalog_moderation.book_categories AS c
    JOIN eligible AS d ON d.category_slug = c.slug
    WHERE c.active
    GROUP BY c.slug, c.label
    ORDER BY count(*) DESC, c.slug
    LIMIT 2
  ),
  rails AS (
    SELECT 'demo'::text AS key, 'Demo Stories'::text AS label, 0::bigint AS position
    UNION ALL
    SELECT 'category-' || p.slug, p.label, row_number() OVER (ORDER BY p.book_count DESC, p.slug)
    FROM popular AS p
  )
  SELECT r.key, r.label, d.id, d.title, d.author, d.category,
         d.cover_url, d.reading_time, d.origin, d.file_format
  FROM rails AS r
  CROSS JOIN LATERAL (
    SELECT b.*
    FROM eligible AS b
    WHERE (r.key = 'demo' AND b.origin = 'demo') OR r.key = 'category-' || b.category_slug
    ORDER BY b.created_at DESC, b.id DESC
    LIMIT 12
  ) AS d
  ORDER BY r.position, d.created_at DESC, d.id DESC;
$$;

CREATE FUNCTION public.get_discover_save_states(p_ids uuid[])
RETURNS TABLE (id uuid, can_save boolean, is_saved boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT d.id,
         (d.origin = 'catalog_import' OR
           (d.origin = 'user_upload' AND d.uploaded_by IS NOT NULL AND d.uploaded_by <> auth.uid())),
         EXISTS (
           SELECT 1 FROM public.document_library_memberships AS membership
           WHERE membership.user_id = auth.uid() AND membership.document_id = d.id
         )
  FROM catalog_moderation.discover_books AS d
  WHERE auth.uid() IS NOT NULL AND public.pilot_access_allowed()
    AND d.id = ANY(p_ids[1:36]);
$$;

REVOKE ALL ON FUNCTION public.list_discover_home_rails(), public.get_discover_save_states(uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_discover_home_rails(), public.get_discover_save_states(uuid[])
  TO authenticated;
