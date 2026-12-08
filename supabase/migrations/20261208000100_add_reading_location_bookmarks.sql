-- Whole-book bookmarks remain available to the currently deployed reader
-- during the transition. Existing library memberships need no backfill.
CREATE TABLE public.reading_location_bookmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  location_version smallint NOT NULL DEFAULT 1 CHECK (location_version = 1),
  format text NOT NULL,
  pdf_page integer,
  epub_cfi text,
  txt_chapter_index integer,
  txt_chapter_progress numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reading_location_bookmark_format CHECK (
    CASE format
      WHEN 'pdf' THEN
        pdf_page IS NOT NULL AND pdf_page > 0
        AND epub_cfi IS NULL AND txt_chapter_index IS NULL AND txt_chapter_progress IS NULL
      WHEN 'epub' THEN
        epub_cfi IS NOT NULL AND char_length(epub_cfi) BETWEEN 10 AND 8192
        AND epub_cfi LIKE 'epubcfi(/%)'
        AND pdf_page IS NULL AND txt_chapter_index IS NULL AND txt_chapter_progress IS NULL
      WHEN 'txt' THEN
        txt_chapter_index IS NOT NULL AND txt_chapter_index >= 0
        AND txt_chapter_progress IS NOT NULL AND txt_chapter_progress BETWEEN 0 AND 1
        AND pdf_page IS NULL AND epub_cfi IS NULL
      ELSE false
    END
  )
);

CREATE SCHEMA reading_bookmarks;

-- A PostgreSQL database has a fixed server encoding. Converting to UTF-8
-- makes the digest independent of the database encoding and session settings.
CREATE FUNCTION reading_bookmarks.cfi_digest(cfi text)
RETURNS bytea
LANGUAGE sql
IMMUTABLE STRICT
SET search_path = pg_catalog
AS $$ SELECT sha256(convert_to(cfi, 'UTF8')) $$;

-- A digest avoids the btree entry limit for long EPUB CFIs. NULLS NOT
-- DISTINCT lets the unused coordinates participate in duplicate prevention.
CREATE UNIQUE INDEX reading_location_bookmarks_unique_location_idx
  ON public.reading_location_bookmarks (
    user_id, document_id, location_version, format,
    pdf_page, reading_bookmarks.cfi_digest(epub_cfi), txt_chapter_index, txt_chapter_progress
  ) NULLS NOT DISTINCT;

CREATE INDEX reading_location_bookmarks_document_idx
  ON public.reading_location_bookmarks (document_id);

ALTER TABLE public.reading_location_bookmarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reading_location_bookmarks FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.reading_location_bookmarks TO authenticated;
GRANT INSERT (document_id, format, pdf_page, epub_cfi, txt_chapter_index, txt_chapter_progress)
  ON public.reading_location_bookmarks TO authenticated;

-- Store coordinates only. Document metadata is read separately through the
-- existing document policies. The account can remove its own locked bookmark.
CREATE POLICY select_own_reading_location_bookmarks
  ON public.reading_location_bookmarks FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY insert_own_reading_location_bookmarks
  ON public.reading_location_bookmarks FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.documents AS document
      WHERE document.id = reading_location_bookmarks.document_id
        AND coalesce(document.file_format, 'txt') = reading_location_bookmarks.format
    )
  );

CREATE POLICY delete_own_reading_location_bookmarks
  ON public.reading_location_bookmarks FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
