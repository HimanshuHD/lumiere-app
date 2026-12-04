CREATE TABLE catalog_moderation.book_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60 AND label = btrim(label)),
  sort_order integer NOT NULL CHECK (sort_order BETWEEN 0 AND 10000),
  active boolean NOT NULL DEFAULT true,
  CHECK (slug <> 'others' OR (label = 'Others' AND active))
);

CREATE UNIQUE INDEX book_categories_label_key
ON catalog_moderation.book_categories (lower(label));

INSERT INTO catalog_moderation.book_categories (slug, label, sort_order) VALUES
  ('fiction', 'Fiction', 10), ('non-fiction', 'Non-Fiction', 20), ('science', 'Science', 30),
  ('history', 'History', 40), ('technology', 'Technology', 50), ('philosophy', 'Philosophy', 60),
  ('adventure', 'Adventure', 70);
INSERT INTO catalog_moderation.book_categories (id, slug, label, sort_order)
VALUES ('16900000-0000-4000-8000-000000000001', 'others', 'Others', 10000);

-- Keep original tags that changed during the upgrade for operator review.
CREATE TABLE catalog_moderation.original_document_categories (
  document_id uuid PRIMARY KEY REFERENCES public.documents(id) ON DELETE CASCADE,
  original_label text NOT NULL
);

ALTER TABLE public.documents ADD COLUMN category_id uuid
  REFERENCES catalog_moderation.book_categories(id);
CREATE INDEX documents_category_id_idx ON public.documents (category_id);

CREATE FUNCTION catalog_moderation.resolve_book_category(p_labels text[])
RETURNS catalog_moderation.book_categories
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT c.*
  FROM catalog_moderation.book_categories c
  LEFT JOIN LATERAL (
    SELECT ordinal
    FROM unnest(p_labels) WITH ORDINALITY AS entry(label, ordinal)
    WHERE lower(btrim(entry.label)) = lower(c.label)
    ORDER BY ordinal
    LIMIT 1
  ) AS match ON true
  WHERE c.active AND (c.slug = 'others' OR match.ordinal IS NOT NULL)
  ORDER BY match.ordinal NULLS LAST, c.sort_order
  LIMIT 1;
$$;

WITH mapped AS (
  SELECT d.id, d.category AS old_label, c.id AS category_id, c.label
  FROM public.documents d
  CROSS JOIN LATERAL catalog_moderation.resolve_book_category(ARRAY[d.category]) c
), archived AS (
  INSERT INTO catalog_moderation.original_document_categories (document_id, original_label)
  SELECT id, old_label FROM mapped WHERE old_label IS DISTINCT FROM label
)
UPDATE public.documents d
SET category_id = mapped.category_id, category = mapped.label
FROM mapped WHERE mapped.id = d.id;

ALTER TABLE public.documents ALTER COLUMN category_id SET NOT NULL,
  ALTER COLUMN category_id SET DEFAULT '16900000-0000-4000-8000-000000000001';

CREATE FUNCTION catalog_moderation.assign_book_category()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  LOCK TABLE catalog_moderation.book_categories IN SHARE MODE;
  -- Existing clients send category text. The server derives the foreign key.
  SELECT c.id, c.label INTO NEW.category_id, NEW.category
  FROM catalog_moderation.resolve_book_category(ARRAY[NEW.category]) c;
  RETURN NEW;
END;
$$;

CREATE TRIGGER assign_book_category
BEFORE INSERT OR UPDATE OF category, category_id ON public.documents
FOR EACH ROW EXECUTE FUNCTION catalog_moderation.assign_book_category();

CREATE TABLE catalog_moderation.book_category_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60 AND label = btrim(label)),
  reason text CHECK (char_length(reason) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  category_id uuid REFERENCES catalog_moderation.book_categories(id),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  reviewed_at timestamptz,
  reviewer_id uuid,
  decision_note text CHECK (char_length(decision_note) <= 500)
);

CREATE UNIQUE INDEX book_category_requests_pending_key
ON catalog_moderation.book_category_requests(lower(label)) WHERE status = 'pending';

ALTER TABLE catalog_moderation.book_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_moderation.original_document_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_moderation.book_category_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_moderation.book_categories, catalog_moderation.original_document_categories,
  catalog_moderation.book_category_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION catalog_moderation.resolve_book_category(text[]), catalog_moderation.assign_book_category()
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.list_book_categories(p_include_inactive boolean DEFAULT false)
RETURNS TABLE (id uuid, slug text, label text, sort_order integer, active boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.pilot_access_allowed()
      OR (p_include_inactive AND NOT public.is_catalog_admin()) THEN
    RAISE EXCEPTION 'Category list access is restricted.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT c.id, c.slug, c.label, c.sort_order, c.active
    FROM catalog_moderation.book_categories c
    WHERE p_include_inactive OR c.active
    ORDER BY c.slug = 'others', c.sort_order, c.label;
END;
$$;

CREATE FUNCTION public.resolve_import_book_category(p_labels text[])
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT c.label FROM catalog_moderation.resolve_book_category(p_labels[1:40]) c;
$$;

CREATE FUNCTION catalog_moderation.create_book_category(p_label text, p_sort_order integer)
RETURNS uuid LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  category_id uuid := gen_random_uuid();
  new_slug text := btrim(regexp_replace(lower(p_label), '[^a-z0-9]+', '-', 'g'), '-');
BEGIN
  IF new_slug = '' THEN new_slug := 'category'; END IF;
  IF EXISTS (SELECT 1 FROM catalog_moderation.book_categories WHERE slug = new_slug) THEN
    new_slug := new_slug || '-' || left(category_id::text, 8);
  END IF;
  INSERT INTO catalog_moderation.book_categories (id, slug, label, sort_order)
    VALUES (category_id, new_slug, p_label, p_sort_order);
  RETURN category_id;
END;
$$;
REVOKE ALL ON FUNCTION catalog_moderation.create_book_category(text, integer) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.manage_book_category(
  p_label text, p_sort_order integer, p_active boolean, p_id uuid DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  new_label text := btrim(p_label);
  previous catalog_moderation.book_categories;
BEGIN
  IF NOT public.is_catalog_admin() OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF new_label IS NULL OR char_length(new_label) NOT BETWEEN 1 AND 60
     OR lower(new_label) = 'all' OR p_sort_order IS NULL OR p_sort_order NOT BETWEEN 0 AND 10000
     OR p_active IS NULL THEN
    RAISE EXCEPTION 'Enter a category name and a valid display order.' USING ERRCODE = '22023';
  END IF;
  LOCK TABLE catalog_moderation.book_categories IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM catalog_moderation.book_categories c
    WHERE lower(c.label) = lower(new_label) AND c.id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'A category with this name already exists.' USING ERRCODE = '23505';
  END IF;
  IF p_id IS NULL THEN
    IF NOT p_active THEN
      RAISE EXCEPTION 'A new category must be active.' USING ERRCODE = '22023';
    END IF;
    RETURN catalog_moderation.create_book_category(new_label, p_sort_order);
  END IF;

  SELECT * INTO previous FROM catalog_moderation.book_categories WHERE id = p_id;
  IF NOT FOUND OR previous.slug = 'others' THEN
    RAISE EXCEPTION 'The category is unavailable for editing.' USING ERRCODE = '22023';
  END IF;

  UPDATE catalog_moderation.book_categories SET label = new_label, sort_order = p_sort_order, active = p_active WHERE id = p_id;
  IF NOT p_active OR previous.label IS DISTINCT FROM new_label THEN
    UPDATE public.documents SET category = CASE WHEN p_active THEN new_label ELSE 'Others' END
    WHERE category_id = p_id;
  END IF;
  RETURN p_id;
END;
$$;

CREATE FUNCTION public.request_book_category(p_label text, p_reason text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  new_label text := btrim(p_label);
  request_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Sign in to request a category.' USING ERRCODE = '42501';
  END IF;
  IF new_label IS NULL OR char_length(new_label) NOT BETWEEN 1 AND 60
     OR lower(new_label) = 'all' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Enter a category name and an optional reason of up to 500 characters.' USING ERRCODE = '22023';
  END IF;
  LOCK TABLE catalog_moderation.book_categories IN SHARE MODE;
  IF EXISTS (SELECT 1 FROM catalog_moderation.book_categories c WHERE lower(c.label) = lower(new_label)) THEN
    RAISE EXCEPTION 'A category with this name already exists.' USING ERRCODE = '23505';
  END IF;
  INSERT INTO catalog_moderation.book_category_requests AS r (requester_id, label, reason)
  VALUES (auth.uid(), new_label, nullif(btrim(p_reason), ''))
  ON CONFLICT DO NOTHING RETURNING r.id INTO request_id;
  IF request_id IS NULL THEN
    RAISE EXCEPTION 'A request for this category is already pending.' USING ERRCODE = '23505';
  END IF;
  RETURN request_id;
END;
$$;

CREATE FUNCTION public.list_book_category_requests(p_admin boolean DEFAULT false)
RETURNS TABLE (id uuid, label text, reason text, status text, decision_note text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.pilot_access_allowed()
      OR (p_admin AND NOT public.is_catalog_admin()) THEN
    RAISE EXCEPTION 'Category request access is restricted.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT r.id, r.label, r.reason, r.status, r.decision_note, r.created_at
    FROM catalog_moderation.book_category_requests r WHERE p_admin OR r.requester_id = auth.uid()
    ORDER BY r.status <> 'pending', r.created_at DESC, r.id
    LIMIT 100;
END;
$$;

CREATE FUNCTION public.review_book_category_request(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  request catalog_moderation.book_category_requests;
  target_id uuid;
  note text := nullif(btrim(p_note), '');
BEGIN
  IF NOT public.is_catalog_admin() OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL OR (NOT p_approve AND note IS NULL) OR char_length(note) > 500 THEN
    RAISE EXCEPTION 'Enter a rejection reason of up to 500 characters.' USING ERRCODE = '22023';
  END IF;

  LOCK TABLE catalog_moderation.book_categories IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO request FROM catalog_moderation.book_category_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR request.status <> 'pending' THEN
    RAISE EXCEPTION 'This request is no longer pending. Reload the queue.' USING ERRCODE = '40001';
  END IF;
  IF p_approve THEN
    SELECT id INTO target_id FROM catalog_moderation.book_categories WHERE lower(label) = lower(request.label) AND active;
    IF target_id IS NULL THEN
      target_id := public.manage_book_category(request.label, 100, true);
    END IF;
  END IF;

  UPDATE catalog_moderation.book_category_requests
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      category_id = target_id, decision_note = note, reviewer_id = auth.uid(), reviewed_at = statement_timestamp()
  WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.list_book_categories(boolean), public.manage_book_category(text, integer, boolean, uuid),
  public.request_book_category(text, text), public.list_book_category_requests(boolean),
  public.review_book_category_request(uuid, boolean, text), public.resolve_import_book_category(text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_book_categories(boolean), public.manage_book_category(text, integer, boolean, uuid),
  public.request_book_category(text, text), public.list_book_category_requests(boolean),
  public.review_book_category_request(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_import_book_category(text[]) TO service_role;
