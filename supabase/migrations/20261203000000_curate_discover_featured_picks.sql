CREATE TABLE catalog_moderation.featured_picks (
  position integer PRIMARY KEY CHECK (position BETWEEN 1 AND 20),
  document_id uuid UNIQUE NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE
);

CREATE TABLE catalog_moderation.featured_pick_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL,
  previous_ids uuid[] NOT NULL,
  document_ids uuid[] NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

ALTER TABLE catalog_moderation.featured_picks ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_moderation.featured_pick_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_moderation.featured_picks, catalog_moderation.featured_pick_changes
  FROM PUBLIC, anon, authenticated;

-- Discovery applies the same eligibility to admins and readers.
CREATE VIEW catalog_moderation.featured_pick_candidates AS
SELECT d.id, d.title, d.author, d.category, d.cover_url, d.reading_time,
       d.summary, d.origin, d.file_format
FROM public.documents AS d
WHERE d.visibility = 'shared'
  AND d.origin IN ('demo', 'catalog_import', 'user_upload')
  AND (d.origin <> 'catalog_import' OR public.catalog_import_edition_state(d.source_identity) = 'active');

REVOKE ALL ON catalog_moderation.featured_pick_candidates FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.list_discover_featured_picks()
RETURNS TABLE (
  id uuid, title text, author text, category text, cover_url text,
  reading_time integer, summary text, origin text, file_format text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT d.id, d.title, d.author, d.category, d.cover_url, d.reading_time,
         d.summary, d.origin, d.file_format
  FROM catalog_moderation.featured_picks AS pick
  JOIN catalog_moderation.featured_pick_candidates AS d ON d.id = pick.document_id
  WHERE auth.uid() IS NOT NULL AND public.pilot_access_allowed()
  ORDER BY pick.position;
$$;

CREATE FUNCTION public.list_discover_featured_pick_options(p_search text DEFAULT '')
RETURNS TABLE (id uuid, title text, author text, pick_position integer, eligible boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_catalog_admin() OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Catalog administrator access is required.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT pick.document_id, d.title, d.author, pick.position, d.id IS NOT NULL
    FROM catalog_moderation.featured_picks AS pick
    LEFT JOIN catalog_moderation.featured_pick_candidates AS d ON d.id = pick.document_id
    ORDER BY pick.position;
  RETURN QUERY
    SELECT d.id, d.title, d.author, NULL::integer, true
    FROM catalog_moderation.featured_pick_candidates AS d
    WHERE NOT EXISTS (
      SELECT 1 FROM catalog_moderation.featured_picks AS pick WHERE pick.document_id = d.id
    )
      AND (
        pg_catalog.strpos(pg_catalog.lower(d.title), pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(p_search), 100))) > 0
        OR pg_catalog.strpos(pg_catalog.lower(d.author), pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(p_search), 100))) > 0
      )
    ORDER BY d.title, d.id
    LIMIT 30;
END;
$$;

CREATE FUNCTION public.set_discover_featured_picks(p_expected_ids uuid[], p_document_ids uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  current_ids uuid[];
  requested_count integer := pg_catalog.cardinality(p_document_ids);
BEGIN
  IF NOT public.is_catalog_admin() OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Catalog administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF requested_count IS NULL OR requested_count NOT BETWEEN 5 AND 20 OR
     requested_count <> (SELECT count(DISTINCT id) FROM pg_catalog.unnest(p_document_ids) AS requested(id)) THEN
    RAISE EXCEPTION 'Select 5 to 20 distinct featured books.' USING ERRCODE = '22023';
  END IF;

  LOCK TABLE catalog_moderation.featured_picks IN SHARE ROW EXCLUSIVE MODE;
  SELECT coalesce(pg_catalog.array_agg(pick.document_id ORDER BY pick.position), '{}'::uuid[])
    INTO current_ids FROM catalog_moderation.featured_picks AS pick;
  IF current_ids IS DISTINCT FROM p_expected_ids THEN
    RAISE EXCEPTION 'Featured picks changed. Reload before saving.' USING ERRCODE = '40001';
  END IF;

  IF requested_count <> (
    SELECT count(*) FROM catalog_moderation.featured_pick_candidates AS candidate
    WHERE candidate.id = ANY(p_document_ids)
  ) THEN
    RAISE EXCEPTION 'Select only books that are available in Discover.' USING ERRCODE = '22023';
  END IF;
  IF current_ids = p_document_ids THEN RETURN; END IF;

  DELETE FROM catalog_moderation.featured_picks;
  INSERT INTO catalog_moderation.featured_picks (position, document_id)
    SELECT ordinal::integer, id FROM pg_catalog.unnest(p_document_ids) WITH ORDINALITY AS requested(id, ordinal);
  INSERT INTO catalog_moderation.featured_pick_changes (actor_id, previous_ids, document_ids)
    VALUES (auth.uid(), current_ids, p_document_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.list_discover_featured_picks() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_discover_featured_pick_options(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_discover_featured_picks(uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_discover_featured_picks() TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_discover_featured_pick_options(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_discover_featured_picks(uuid[], uuid[]) TO authenticated;

-- Install the initial collection only when all five demo stories are present.
WITH configured(position, document_id) AS (
  VALUES
    (1, '4350bfc7-cd8c-4725-9d1b-9051c7a32866'::uuid),
    (2, 'e488bba3-8393-4b5b-8070-be2ac30da5ae'::uuid),
    (3, '5f85fae3-360a-45d9-a9cb-513c302e079e'::uuid),
    (4, '77123519-4519-4883-9e24-b728caec341a'::uuid),
    (5, '666d33ce-a9a8-4d2c-9d63-483188180020'::uuid)
), eligible AS (
  SELECT configured.*
  FROM configured
  JOIN catalog_moderation.featured_pick_candidates AS d ON d.id = configured.document_id
  WHERE d.origin = 'demo'
)
INSERT INTO catalog_moderation.featured_picks (position, document_id)
SELECT position, document_id FROM eligible
WHERE (SELECT count(*) FROM eligible) = 5;
