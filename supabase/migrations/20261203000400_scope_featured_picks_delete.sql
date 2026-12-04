-- Scope the delete to the locked set of picks for compatibility with pg-safeupdate.
CREATE OR REPLACE FUNCTION public.set_discover_featured_picks(p_expected_ids uuid[], p_document_ids uuid[])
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

  DELETE FROM catalog_moderation.featured_picks AS pick
  WHERE pick.document_id = ANY(current_ids);
  INSERT INTO catalog_moderation.featured_picks (position, document_id)
    SELECT ordinal::integer, id FROM pg_catalog.unnest(p_document_ids) WITH ORDINALITY AS requested(id, ordinal);
  INSERT INTO catalog_moderation.featured_pick_changes (actor_id, previous_ids, document_ids)
    VALUES (auth.uid(), current_ids, p_document_ids);
END;
$$;
