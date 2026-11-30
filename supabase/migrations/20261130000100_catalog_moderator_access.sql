-- Only the definer functions access these tables on behalf of API users.
CREATE TABLE public.catalog_moderator_access (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0)
);

CREATE TABLE public.catalog_moderator_audit (
  operation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  target_id uuid NOT NULL,
  revision bigint NOT NULL,
  previously_enabled boolean NOT NULL,
  enabled boolean NOT NULL,
  reason text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (target_id, revision)
);

ALTER TABLE public.catalog_moderator_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_moderator_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalog_moderator_access, public.catalog_moderator_audit
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.set_catalog_moderator_access(
  p_target uuid, p_enabled boolean, p_expected_revision bigint, p_reason text
) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  actor uuid := auth.uid();
  current_enabled boolean;
  current_revision bigint;
  target_role text;
BEGIN
  IF NOT public.is_catalog_admin() OR actor = p_target THEN
    RAISE EXCEPTION 'Administrator authority over another account is required.' USING ERRCODE = '42501';
  END IF;
  IF p_target IS NULL OR p_enabled IS NULL OR p_expected_revision IS NULL
     OR p_expected_revision < 0 OR nullif(btrim(p_reason), '') IS NULL OR length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Provide a target, decision, revision and reason (1–500 characters).' USING ERRCODE = '22023';
  END IF;

  -- Serialize with operator role changes as well as competing moderator decisions.
  PERFORM id FROM auth.users WHERE id IN (actor, p_target) ORDER BY id FOR UPDATE;
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Administrator access was revoked.' USING ERRCODE = '42501';
  END IF;
  SELECT raw_app_meta_data->>'role' INTO target_role FROM auth.users WHERE id = p_target;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown target account.' USING ERRCODE = 'P0002';
  END IF;
  IF target_role IS NOT NULL AND target_role <> 'user' THEN
    RAISE EXCEPTION 'Target has a reserved role.' USING ERRCODE = '42501';
  END IF;

  SELECT enabled, revision INTO current_enabled, current_revision
    FROM public.catalog_moderator_access WHERE user_id = p_target;
  IF NOT FOUND THEN
    current_enabled := false;
    current_revision := 0;
  END IF;
  IF current_enabled = p_enabled THEN
    RETURN current_revision;
  END IF;
  IF current_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'Moderator access changed. Refresh before retrying.' USING ERRCODE = '40001';
  END IF;
  current_revision := current_revision + 1;
  INSERT INTO public.catalog_moderator_access VALUES (p_target, p_enabled, current_revision)
    ON CONFLICT (user_id) DO UPDATE SET enabled = EXCLUDED.enabled, revision = EXCLUDED.revision;
  INSERT INTO public.catalog_moderator_audit
    (actor_id, target_id, revision, previously_enabled, enabled, reason)
    VALUES (actor, p_target, current_revision, current_enabled, p_enabled, btrim(p_reason));
  RETURN current_revision;
END;
$$;
REVOKE ALL ON FUNCTION public.set_catalog_moderator_access(uuid, boolean, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_catalog_moderator_access(uuid, boolean, bigint, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_catalog_document_deletion_impact(p_document_id uuid)
RETURNS TABLE (
  title text,
  bookmark_users bigint,
  reading_users bigint,
  reading_list_users bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT public.is_catalog_admin() AND NOT EXISTS (
    SELECT 1 FROM public.catalog_moderator_access
    WHERE user_id = auth.uid() AND enabled
  ) THEN
    RAISE EXCEPTION 'Catalog impact inspection access is required.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.documents AS document
    WHERE document.id = p_document_id
      AND document.origin = 'catalog_import'
      AND document.visibility = 'shared'
  ) THEN
    RAISE EXCEPTION 'Canonical catalog document not found.'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY
  SELECT
    document.title,
    (SELECT count(DISTINCT bookmark.user_id)
      FROM public.bookmarks AS bookmark
      WHERE bookmark.document_id = document.id),
    (SELECT count(DISTINCT progress.user_id)
      FROM public.reading_progress AS progress
      WHERE progress.document_id = document.id),
    (SELECT count(DISTINCT list_item.user_id)
      FROM public.reading_list AS list_item
      WHERE list_item.document_id = document.id)
  FROM public.documents AS document
  WHERE document.id = p_document_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_catalog_document_deletion_impact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_catalog_document_deletion_impact(uuid) TO authenticated;
