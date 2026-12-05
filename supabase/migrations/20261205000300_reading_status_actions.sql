-- The reader reports 'opened' only after its first content is ready.
CREATE FUNCTION public.change_document_reading_status(p_user_id uuid, p_document_id uuid, p_action text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  book record;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_user_id OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Reading status is unavailable for this account.' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('to_read', 'reading', 'finished', 'clear', 'opened') THEN
    RAISE EXCEPTION 'Unknown reading status action.' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'clear' THEN
    DELETE FROM public.document_reading_statuses WHERE user_id = actor AND document_id = p_document_id;
    RETURN;
  END IF;

  SELECT d.uploaded_by, d.origin INTO book
  FROM public.documents AS d
  WHERE d.id = p_document_id
    AND (d.uploaded_by = actor OR (
      d.visibility = 'shared' AND d.origin IN ('demo', 'user_upload', 'catalog_import')
    ))
    AND (d.origin <> 'catalog_import' OR NOT catalog_moderation.is_blocked(d.source_identity));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This book is unavailable.' USING ERRCODE = '42501';
  END IF;

  IF book.uploaded_by IS DISTINCT FROM actor THEN
    INSERT INTO public.document_library_memberships (user_id, document_id)
    VALUES (actor, p_document_id) ON CONFLICT (user_id, document_id) DO NOTHING;
  END IF;
  IF p_action = 'opened' THEN
    INSERT INTO public.reading_progress (user_id, document_id)
    VALUES (actor, p_document_id) ON CONFLICT (user_id, document_id) DO NOTHING;
  END IF;

  INSERT INTO public.document_reading_statuses AS saved (user_id, document_id, status)
  VALUES (actor, p_document_id, CASE WHEN p_action = 'opened' THEN 'reading' ELSE p_action END)
  ON CONFLICT (user_id, document_id) DO UPDATE SET status = excluded.status, updated_at = now()
  WHERE saved.status IS DISTINCT FROM excluded.status
    AND (p_action <> 'opened' OR saved.status <> 'finished');
END;
$$;

REVOKE ALL ON FUNCTION public.change_document_reading_status(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_document_reading_status(uuid, uuid, text) TO authenticated;
