-- Reading status is personal history. It also applies to owned books and
-- survives removal of a shared book from My Library.
CREATE TABLE public.document_reading_statuses (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('to_read', 'reading', 'finished')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, document_id)
);

CREATE INDEX document_reading_statuses_document_id_idx
  ON public.document_reading_statuses (document_id);

ALTER TABLE public.document_reading_statuses ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.document_reading_statuses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.document_reading_statuses TO authenticated;

CREATE POLICY select_own_document_reading_statuses
  ON public.document_reading_statuses FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.pilot_access_allowed()));
