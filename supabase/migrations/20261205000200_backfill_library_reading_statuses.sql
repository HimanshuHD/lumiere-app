-- An explicit Reading List entry takes precedence over historical progress.
-- A whole-book bookmark restores a save without inventing a reading location.
WITH legacy_events AS (
  SELECT user_id, document_id, 'to_read' AS status, created_at AS event_at FROM public.reading_list
  UNION ALL
  SELECT user_id, document_id, 'reading', updated_at FROM public.reading_progress
  UNION ALL
  SELECT user_id, document_id, NULL, created_at FROM public.bookmarks
), legacy_books AS (
  SELECT DISTINCT ON (user_id, document_id) user_id, document_id, status, event_at
  FROM legacy_events
  ORDER BY user_id, document_id,
    CASE status WHEN 'to_read' THEN 0 WHEN 'reading' THEN 1 ELSE 2 END,
    event_at DESC NULLS LAST
), eligible_books AS (
  SELECT legacy.*, document.uploaded_by
  FROM legacy_books AS legacy
  JOIN public.documents AS document ON document.id = legacy.document_id
  WHERE document.uploaded_by = legacy.user_id
     OR (
       document.visibility = 'shared'
       AND document.origin IN ('user_upload', 'catalog_import', 'demo')
       AND (document.origin <> 'catalog_import' OR NOT catalog_moderation.is_blocked(document.source_identity))
     )
), restored_memberships AS (
  INSERT INTO public.document_library_memberships (user_id, document_id, created_at)
  SELECT user_id, document_id, coalesce(event_at, now())
  FROM eligible_books
  WHERE uploaded_by IS DISTINCT FROM user_id
  ON CONFLICT (user_id, document_id) DO NOTHING
)
INSERT INTO public.document_reading_statuses (user_id, document_id, status, updated_at)
SELECT user_id, document_id, status, coalesce(event_at, now())
FROM eligible_books
WHERE status IS NOT NULL
ON CONFLICT (user_id, document_id) DO NOTHING;
