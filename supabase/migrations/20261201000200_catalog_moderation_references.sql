CREATE OR REPLACE FUNCTION public.get_locked_document_summaries()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT (to_jsonb(reference) - 'chapters') || jsonb_build_object('chapter_count', 0)
  FROM public.get_locked_user_upload_references() AS reference
  UNION ALL
  SELECT jsonb_build_object(
    'id', document.id, 'title', 'Unavailable catalog edition', 'author', '',
    'category', '', 'summary', '', 'reading_time', 0, 'chapter_count', 0,
    'is_featured', false, 'created_at', document.created_at,
    'origin', 'catalog_import', 'visibility', 'shared', 'catalog_blocked', true
  )
  FROM public.documents AS document
  JOIN catalog_moderation.editions AS edition ON edition.source_identity = document.source_identity
  WHERE auth.uid() IS NOT NULL
    AND NOT public.is_catalog_admin()
    AND document.origin = 'catalog_import' AND edition.state = 'blocked'
    AND (
      EXISTS (SELECT 1 FROM public.document_library_memberships WHERE document_id = document.id AND user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.bookmarks WHERE document_id = document.id AND user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.reading_progress WHERE document_id = document.id AND user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.reading_list WHERE document_id = document.id AND user_id = auth.uid())
    );
$$;

CREATE FUNCTION public.get_catalog_deletion_cleanup_impact(p_document_id uuid)
RETURNS TABLE (memberships bigint, storage_objects bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Catalog administrator access is required.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT (SELECT count(*) FROM public.document_library_memberships WHERE document_id = document.id),
      (SELECT count(DISTINCT candidate.path)
        FROM unnest(ARRAY[document.file_storage_path, document.cover_storage_path]) AS candidate(path)
        WHERE candidate.path IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.documents AS other WHERE other.id <> document.id
            AND (other.file_storage_path = candidate.path OR other.cover_storage_path = candidate.path)
        ))
    FROM public.documents AS document
    WHERE document.id = p_document_id AND document.origin = 'catalog_import';
END;
$$;
REVOKE ALL ON FUNCTION public.get_catalog_deletion_cleanup_impact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_catalog_deletion_cleanup_impact(uuid) TO authenticated;
