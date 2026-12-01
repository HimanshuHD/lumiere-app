-- Catalog restrictions follow the edition identity, including after global deletion.
CREATE SCHEMA catalog_moderation;
REVOKE ALL ON SCHEMA catalog_moderation FROM PUBLIC;

CREATE TABLE catalog_moderation.editions (
  source_identity text PRIMARY KEY,
  state text NOT NULL CHECK (state IN ('active', 'unlisted', 'blocked')),
  reason text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE catalog_moderation.history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_identity text NOT NULL REFERENCES catalog_moderation.editions,
  actor_id uuid NOT NULL,
  previous_state text NOT NULL,
  state text NOT NULL,
  reason text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
REVOKE ALL ON ALL TABLES IN SCHEMA catalog_moderation FROM PUBLIC, anon, authenticated;

CREATE FUNCTION catalog_moderation.lock_edition(p_identity text) RETURNS void
LANGUAGE sql SET search_path = ''
AS $$
  SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_identity, 37));
$$;
REVOKE ALL ON FUNCTION catalog_moderation.lock_edition(text) FROM PUBLIC;

CREATE FUNCTION public.set_catalog_edition_state(p_identity text, p_expected_state text, p_state text, p_reason text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  previous text;
  reason text := pg_catalog.btrim(p_reason);
BEGIN
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Catalog administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF p_identity IS NULL OR p_identity = '' OR p_state IS NULL OR
     p_state NOT IN ('active', 'unlisted', 'blocked') OR
     p_expected_state IS NULL OR reason IS NULL OR pg_catalog.length(reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'A valid edition, state and reason are required.' USING ERRCODE = '22023';
  END IF;
  PERFORM catalog_moderation.lock_edition(p_identity);
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Catalog administrator access is required.' USING ERRCODE = '42501';
  END IF;

  SELECT state INTO previous FROM catalog_moderation.editions WHERE source_identity = p_identity;
  IF previous IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.documents WHERE origin = 'catalog_import' AND source_identity = p_identity) THEN
      RAISE EXCEPTION 'Catalog edition was not found.' USING ERRCODE = 'P0002';
    END IF;
    previous := 'active';
  END IF;
  IF previous = p_state THEN RETURN previous; END IF;
  IF previous IS DISTINCT FROM p_expected_state THEN
    RAISE EXCEPTION 'Catalog edition state changed. Refresh and try again.' USING ERRCODE = '40001';
  END IF;

  INSERT INTO catalog_moderation.editions (source_identity, state, reason)
    VALUES (p_identity, p_state, reason)
    ON CONFLICT (source_identity) DO UPDATE
      SET state = EXCLUDED.state, reason = EXCLUDED.reason, changed_at = pg_catalog.statement_timestamp();
  INSERT INTO catalog_moderation.history (source_identity, actor_id, previous_state, state, reason)
    VALUES (p_identity, auth.uid(), previous, p_state, reason);
  RETURN p_state;
END;
$$;
REVOKE ALL ON FUNCTION public.set_catalog_edition_state(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_catalog_edition_state(text, text, text, text) TO authenticated;

CREATE FUNCTION public.list_catalog_edition_states()
RETURNS TABLE (source_identity text, state text, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Catalog administrator access is required.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT edition.source_identity, edition.state, edition.reason
    FROM catalog_moderation.editions AS edition
    ORDER BY edition.source_identity;
END;
$$;
REVOKE ALL ON FUNCTION public.list_catalog_edition_states() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_catalog_edition_states() TO authenticated;

CREATE FUNCTION public.catalog_import_edition_state(p_identity text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce((SELECT state FROM catalog_moderation.editions WHERE source_identity = p_identity), 'active');
$$;
REVOKE ALL ON FUNCTION public.catalog_import_edition_state(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_import_edition_state(text) TO service_role;

CREATE FUNCTION catalog_moderation.guard_publication() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.origin <> 'catalog_import' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.origin = NEW.origin AND OLD.source_identity IS NOT DISTINCT FROM NEW.source_identity THEN
    RETURN NEW;
  END IF;
  PERFORM catalog_moderation.lock_edition(NEW.source_identity);
  IF public.catalog_import_edition_state(NEW.source_identity) <> 'active' THEN
    RAISE EXCEPTION 'Catalog edition is unavailable for import.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION catalog_moderation.guard_publication() FROM PUBLIC;
CREATE TRIGGER catalog_moderation_guard_publication
BEFORE INSERT OR UPDATE OF origin, source_identity ON public.documents
FOR EACH ROW EXECUTE FUNCTION catalog_moderation.guard_publication();

CREATE FUNCTION catalog_moderation.is_blocked(p_identity text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM catalog_moderation.editions WHERE source_identity = p_identity AND state = 'blocked'
  );
$$;
REVOKE ALL ON FUNCTION catalog_moderation.is_blocked(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalog_moderation.is_blocked(text) TO authenticated;

CREATE POLICY catalog_edition_read_restrictions ON public.documents
AS RESTRICTIVE FOR SELECT TO authenticated
USING (origin <> 'catalog_import' OR NOT catalog_moderation.is_blocked(source_identity) OR public.is_catalog_admin());

CREATE FUNCTION catalog_moderation.has_open_storage_reference(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM public.documents AS document
    JOIN catalog_moderation.editions AS edition ON edition.source_identity = document.source_identity
    WHERE document.origin = 'catalog_import' AND edition.state = 'blocked'
      AND (document.file_storage_path = p_path OR document.cover_storage_path = p_path)
  ) OR EXISTS (
    SELECT 1 FROM public.documents AS document
    WHERE (document.file_storage_path = p_path OR document.cover_storage_path = p_path)
      AND (document.visibility = 'shared' OR document.uploaded_by = auth.uid())
      AND (document.origin <> 'catalog_import' OR NOT catalog_moderation.is_blocked(document.source_identity))
  );
$$;
REVOKE ALL ON FUNCTION catalog_moderation.has_open_storage_reference(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalog_moderation.has_open_storage_reference(text) TO authenticated;

CREATE POLICY catalog_edition_storage_restrictions ON storage.objects
AS RESTRICTIVE FOR SELECT TO authenticated
USING (bucket_id <> 'documents' OR catalog_moderation.has_open_storage_reference(name));

CREATE FUNCTION catalog_moderation.guard_membership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  identity text;
BEGIN
  SELECT source_identity INTO identity FROM public.documents
    WHERE id = NEW.document_id AND origin = 'catalog_import';
  IF identity IS NOT NULL THEN
    PERFORM catalog_moderation.lock_edition(identity);
    IF catalog_moderation.is_blocked(identity) THEN
      RAISE EXCEPTION 'Catalog edition is unavailable.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION catalog_moderation.guard_membership() FROM PUBLIC;
CREATE TRIGGER catalog_moderation_guard_membership
BEFORE INSERT ON public.document_library_memberships
FOR EACH ROW EXECUTE FUNCTION catalog_moderation.guard_membership();

CREATE FUNCTION public.restricted_catalog_feed_editions(p_identities text[]) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(array_agg(source_identity), ARRAY[]::text[])
    FROM catalog_moderation.editions
    WHERE source_identity = ANY(p_identities) AND state IN ('unlisted', 'blocked');
$$;
REVOKE ALL ON FUNCTION public.restricted_catalog_feed_editions(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restricted_catalog_feed_editions(text[]) TO service_role;
