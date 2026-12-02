-- Saving a shared book adds only a reader-owned association. Document and
-- storage authorization still apply independently of library membership.
ALTER POLICY "insert_own_catalog_library_memberships"
  ON public.document_library_memberships
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.documents AS document
      WHERE document.id = document_id
        AND document.visibility = 'shared'
        AND (
          document.origin = 'catalog_import'
          OR (document.origin = 'user_upload' AND document.uploaded_by <> auth.uid())
        )
    )
  );

-- Keep a removable placeholder if an owner makes a saved upload private.
-- Legacy bookmark, reading-list and progress references retain their existing contract.
CREATE OR REPLACE FUNCTION public.get_locked_document_summaries()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT (to_jsonb(reference) - 'chapters') || jsonb_build_object('chapter_count', 0)
  FROM public.get_locked_user_upload_references() AS reference
  WHERE NOT EXISTS (
    SELECT 1 FROM public.document_library_memberships AS saved
    WHERE saved.document_id = reference.id AND saved.user_id = auth.uid()
  )
  UNION ALL
  SELECT jsonb_build_object(
    'id', document.id, 'title', 'Unavailable shared upload', 'author', '',
    'category', '', 'summary', '', 'reading_time', 0, 'chapter_count', 0,
    'is_featured', false, 'origin', 'user_upload', 'visibility', 'private',
    'uploaded_by', document.uploaded_by
  )
  FROM public.document_library_memberships AS saved
  JOIN public.documents AS document ON document.id = saved.document_id
  WHERE saved.user_id = auth.uid()
    AND document.origin = 'user_upload' AND document.visibility = 'private'
    AND document.uploaded_by <> auth.uid()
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
