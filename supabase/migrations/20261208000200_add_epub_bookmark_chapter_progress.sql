-- The CFI stays the canonical EPUB location. Chapter and progress label it
-- for display, and existing bookmarks retain their original coordinates.
ALTER TABLE public.reading_location_bookmarks
  ADD COLUMN epub_chapter integer,
  ADD COLUMN epub_chapter_progress numeric,
  ADD CONSTRAINT reading_location_bookmark_epub_label CHECK (
    (epub_chapter IS NULL AND epub_chapter_progress IS NULL)
    OR (
      format = 'epub'
      AND epub_chapter IS NOT NULL AND epub_chapter > 0
      AND epub_chapter_progress IS NOT NULL AND epub_chapter_progress BETWEEN 0 AND 1
    )
  );

GRANT INSERT (epub_chapter, epub_chapter_progress)
  ON public.reading_location_bookmarks TO authenticated;
