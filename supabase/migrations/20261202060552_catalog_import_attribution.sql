CREATE TABLE catalog_moderation.import_attribution (
  document_id uuid PRIMARY KEY REFERENCES public.documents(id) ON DELETE CASCADE,
  importer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE catalog_moderation.import_attribution ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE catalog_moderation.import_attribution FROM PUBLIC, anon, authenticated;

-- The verified importer supplies the authenticated actor. Store the edition and attribution
-- together so a retry, legacy restoration race, or concurrent reuse cannot replace the actor.
CREATE FUNCTION public.publish_catalog_import(
  p_document jsonb,
  p_importer_id uuid,
  p_restore_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  incoming public.documents := jsonb_populate_record(NULL::public.documents, p_document);
  published public.documents;
BEGIN
  IF p_importer_id IS NULL THEN
    RAISE EXCEPTION 'A verified catalog importer is required.' USING ERRCODE = '22023';
  END IF;

  IF p_restore_id IS NULL THEN
    INSERT INTO public.documents (
      id, title, author, category, cover_url, reading_time, summary, chapters, is_featured,
      origin, visibility, source_identity, source_url, file_storage_path, file_format, file_name
    ) VALUES (
      incoming.id, incoming.title, incoming.author, incoming.category, incoming.cover_url,
      incoming.reading_time, incoming.summary, incoming.chapters, incoming.is_featured,
      'catalog_import', 'shared', incoming.source_identity, incoming.source_url,
      incoming.file_storage_path, incoming.file_format, incoming.file_name
    )
    RETURNING * INTO published;
  ELSE
    UPDATE public.documents AS doc
    SET title = incoming.title, author = incoming.author, category = incoming.category,
        cover_url = incoming.cover_url, reading_time = incoming.reading_time,
        summary = incoming.summary, chapters = incoming.chapters, is_featured = incoming.is_featured,
        origin = 'catalog_import', visibility = 'shared', uploaded_by = NULL,
        source_identity = incoming.source_identity, source_url = incoming.source_url,
        file_storage_path = incoming.file_storage_path, cover_storage_path = NULL,
        file_url = NULL, file_format = incoming.file_format, file_name = incoming.file_name
    WHERE doc.id = p_restore_id AND doc.origin = 'legacy_unowned'
    RETURNING * INTO published;

    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;

  INSERT INTO catalog_moderation.import_attribution (document_id, importer_id)
  VALUES (published.id, p_importer_id);
  RETURN to_jsonb(published);
END;
$$;

REVOKE ALL ON FUNCTION public.publish_catalog_import(jsonb, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_catalog_import(jsonb, uuid, uuid) TO service_role;

CREATE FUNCTION public.get_catalog_import_attribution(p_document_ids uuid[])
RETURNS TABLE (document_id uuid, importer_name text, imported_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Catalog administrator access is required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT attribution.document_id,
    coalesce(nullif(btrim(profile.full_name), ''),
      nullif(btrim(account.raw_user_meta_data->>'full_name'), ''),
      nullif(btrim(account.raw_user_meta_data->>'name'), '')),
    attribution.imported_at
  FROM catalog_moderation.import_attribution AS attribution
  LEFT JOIN auth.users AS account ON account.id = attribution.importer_id
  LEFT JOIN public.profiles AS profile ON profile.id = account.id
  WHERE attribution.document_id = ANY(p_document_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.get_catalog_import_attribution(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_catalog_import_attribution(uuid[]) TO authenticated;
