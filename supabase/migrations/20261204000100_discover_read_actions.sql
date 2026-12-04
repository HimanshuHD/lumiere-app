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
          document.origin IN ('catalog_import', 'demo')
          OR (document.origin = 'user_upload' AND document.uploaded_by <> auth.uid())
        )
    )
  );

CREATE OR REPLACE FUNCTION public.get_discover_save_states(p_ids uuid[])
RETURNS TABLE (id uuid, can_save boolean, is_saved boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT d.id,
         (d.origin IN ('demo', 'catalog_import') OR
           (d.origin = 'user_upload' AND d.uploaded_by IS NOT NULL AND d.uploaded_by <> auth.uid())),
         EXISTS (
           SELECT 1 FROM public.document_library_memberships AS membership
           WHERE membership.user_id = auth.uid() AND membership.document_id = d.id
         )
  FROM catalog_moderation.discover_books AS d
  WHERE auth.uid() IS NOT NULL AND public.pilot_access_allowed()
    AND d.id = ANY(p_ids[1:36]);
$$;

CREATE OR REPLACE FUNCTION public.get_discover_book(p_id uuid)
RETURNS TABLE (
  id uuid, title text, author text, category text, cover_url text,
  reading_time integer, origin text, file_format text, summary text,
  can_save boolean, is_saved boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT d.id, d.title, d.author, d.category, d.cover_url, d.reading_time,
         d.origin, d.file_format, d.summary,
         (d.origin IN ('demo', 'catalog_import') OR
           (d.origin = 'user_upload' AND d.uploaded_by IS NOT NULL AND d.uploaded_by <> auth.uid())),
         EXISTS (
           SELECT 1 FROM public.document_library_memberships AS membership
           WHERE membership.user_id = auth.uid() AND membership.document_id = d.id
         )
  FROM catalog_moderation.discover_books AS d
  WHERE d.id = p_id AND auth.uid() IS NOT NULL AND public.pilot_access_allowed();
$$;

-- Existing accounts already saw the shared demos in My Library. Materialize those
-- memberships on upgrade so each reader can subsequently remove individual demos.
INSERT INTO public.document_library_memberships (user_id, document_id)
SELECT u.id, d.id FROM auth.users AS u CROSS JOIN public.documents AS d
WHERE d.origin = 'demo' AND d.visibility = 'shared'
ON CONFLICT (user_id, document_id) DO NOTHING;

-- Re-opening a book preserves its saved position and never duplicates a membership.
CREATE FUNCTION public.start_discover_read(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  book record;
BEGIN
  SELECT * INTO book FROM public.get_discover_book(p_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This book is unavailable in Discover.' USING ERRCODE = '42501';
  END IF;
  IF book.can_save THEN
    INSERT INTO public.document_library_memberships (user_id, document_id)
    VALUES (auth.uid(), p_id) ON CONFLICT (user_id, document_id) DO NOTHING;
  END IF;
  INSERT INTO public.reading_progress (user_id, document_id)
  VALUES (auth.uid(), p_id) ON CONFLICT (user_id, document_id) DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.start_discover_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_discover_read(uuid) TO authenticated;
