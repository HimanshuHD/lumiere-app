ALTER TABLE catalog_moderation.moderator_request_events
  ADD COLUMN decision_reason text CHECK (char_length(decision_reason) BETWEEN 1 AND 500),
  ADD COLUMN internal_note text CHECK (char_length(internal_note) BETWEEN 1 AND 500),
  ADD CONSTRAINT moderator_request_review_reason_required
    CHECK ((event IN ('approved', 'rejected')) = (decision_reason IS NOT NULL)),
  ADD CONSTRAINT moderator_request_review_notes_only
    CHECK (internal_note IS NULL OR event IN ('approved', 'rejected'));

CREATE UNIQUE INDEX moderator_requests_one_resolution
  ON catalog_moderation.moderator_request_events (request_id) WHERE event <> 'submitted';
CREATE INDEX moderator_requests_pending_queue
  ON catalog_moderation.moderator_requests (created_at, id) WHERE status = 'pending';
CREATE INDEX moderator_requests_decision_history
  ON catalog_moderation.moderator_requests (resolved_at DESC, id DESC) WHERE status <> 'pending';

ALTER TABLE public.catalog_moderator_audit
  ADD COLUMN request_id uuid UNIQUE REFERENCES catalog_moderation.moderator_requests(id) ON DELETE SET NULL;

CREATE FUNCTION catalog_moderation.require_moderator_request_reviewer()
RETURNS void
LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM catalog_moderation.require_moderator_request_account();
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Administrator access is required to review moderator requests.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE FUNCTION catalog_moderation.can_approve_moderator_applicant(p_target uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users AS account
    WHERE account.id = p_target AND NOT account.is_anonymous
      AND coalesce(account.raw_app_meta_data->>'role', 'user') = 'user'
      AND NOT EXISTS (
        SELECT 1 FROM public.catalog_moderator_access AS access
        WHERE access.user_id = account.id AND access.enabled
      )
      AND EXISTS (
        SELECT 1 FROM pilot_admission.settings AS settings WHERE settings.singleton
          AND (NOT settings.enabled OR EXISTS (
            SELECT 1 FROM pilot_admission.approved_accounts AS admission WHERE admission.user_id = account.id
          ))
      )
  );
$$;

CREATE FUNCTION catalog_moderation.lock_moderator_decision_accounts(p_target uuid)
RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF NOT public.is_catalog_admin() OR actor = p_target THEN
    RAISE EXCEPTION 'Administrator authority over another account is required.' USING ERRCODE = '42501';
  END IF;

  -- Applicant operations lock the same account row. Lock both accounts before any request row.
  PERFORM id FROM auth.users WHERE id IN (actor, p_target) ORDER BY id FOR UPDATE;
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Administrator access was revoked.' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- Both callers hold the account locks before using this shared write path.
CREATE FUNCTION catalog_moderation.write_moderator_access(
  p_target uuid, p_enabled boolean, p_expected_revision bigint, p_reason text, p_request_id uuid
) RETURNS bigint
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  target_role text;
  current_enabled boolean;
  current_revision bigint;
  pending_id uuid;
BEGIN
  SELECT raw_app_meta_data->>'role' INTO target_role FROM auth.users WHERE id = p_target;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown target account.' USING ERRCODE = 'P0002';
  END IF;
  IF coalesce(target_role, 'user') <> 'user' THEN
    RAISE EXCEPTION 'Target has a reserved role.' USING ERRCODE = '42501';
  END IF;

  IF p_enabled AND p_request_id IS NULL THEN
    SELECT request.id INTO pending_id FROM catalog_moderation.moderator_requests AS request
    WHERE request.applicant_id = p_target AND request.status = 'pending';
    IF FOUND THEN
      RAISE EXCEPTION 'Review the pending moderator request before granting access.'
        USING ERRCODE = 'PT409', DETAIL = pending_id::text;
    END IF;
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
  INSERT INTO public.catalog_moderator_access (user_id, enabled, revision)
  VALUES (p_target, p_enabled, current_revision)
  ON CONFLICT (user_id) DO UPDATE SET enabled = EXCLUDED.enabled, revision = EXCLUDED.revision;
  INSERT INTO public.catalog_moderator_audit
    (actor_id, target_id, revision, previously_enabled, enabled, reason, request_id)
  VALUES (auth.uid(), p_target, current_revision, current_enabled, p_enabled, p_reason, p_request_id);
  RETURN current_revision;
END;
$$;

REVOKE ALL ON FUNCTION catalog_moderation.require_moderator_request_reviewer(),
  catalog_moderation.can_approve_moderator_applicant(uuid),
  catalog_moderation.lock_moderator_decision_accounts(uuid),
  catalog_moderation.write_moderator_access(uuid, boolean, bigint, text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_catalog_moderator_access(
  p_target uuid, p_enabled boolean, p_expected_revision bigint, p_reason text
) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM catalog_moderation.lock_moderator_decision_accounts(p_target);
  IF p_target IS NULL OR p_enabled IS NULL OR p_expected_revision IS NULL
     OR p_expected_revision < 0 OR nullif(btrim(p_reason), '') IS NULL OR length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Provide a target, decision, revision and reason (1–500 characters).' USING ERRCODE = '22023';
  END IF;
  RETURN catalog_moderation.write_moderator_access(p_target, p_enabled, p_expected_revision, btrim(p_reason), NULL);
END;
$$;

CREATE FUNCTION public.count_pending_moderator_requests()
RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM catalog_moderation.require_moderator_request_reviewer();
  RETURN (SELECT count(*) FROM catalog_moderation.moderator_requests WHERE status = 'pending');
END;
$$;

CREATE FUNCTION public.list_admin_moderator_requests(
  p_status text DEFAULT 'pending', p_cursor_at timestamptz DEFAULT NULL,
  p_cursor_id uuid DEFAULT NULL, p_limit integer DEFAULT 25, p_request_id uuid DEFAULT NULL
)
RETURNS TABLE (
  request_id uuid, applicant_id uuid, display_name text, email text, catalog_role text,
  moderator_revision bigint, can_approve boolean, status text, reason text, created_at timestamptz,
  resolved_at timestamptz, reviewer_id uuid, decision_reason text, internal_note text, cursor_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM catalog_moderation.require_moderator_request_reviewer();
  IF p_status IS NULL OR p_status NOT IN ('pending', 'history', 'approved', 'rejected', 'cancelled')
     OR (p_cursor_at IS NULL) <> (p_cursor_id IS NULL)
     OR (p_request_id IS NOT NULL AND p_cursor_at IS NOT NULL)
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Provide a valid filter, both cursor values, and a page size from 1 to 100.'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY SELECT request.id, account.id,
    left(coalesce(nullif(btrim(profile.full_name), ''), nullif(btrim(account.raw_user_meta_data->>'full_name'), ''),
      nullif(btrim(account.raw_user_meta_data->>'name'), '')), 200),
    account.email::text,
    CASE WHEN account.raw_app_meta_data->>'role' = 'admin' THEN 'admin'
      WHEN access.enabled THEN 'catalog_moderator' ELSE 'user' END,
    coalesce(access.revision, 0), request.status = 'pending' AND account.id <> auth.uid()
      AND catalog_moderation.can_approve_moderator_applicant(account.id),
    request.status, request.reason, request.created_at, request.resolved_at,
    review.actor_id, review.decision_reason, review.internal_note,
    coalesce(request.resolved_at, request.created_at)
  FROM catalog_moderation.moderator_requests AS request
  JOIN auth.users AS account ON account.id = request.applicant_id
  LEFT JOIN public.profiles AS profile ON profile.id = account.id
  LEFT JOIN public.catalog_moderator_access AS access ON access.user_id = account.id
  LEFT JOIN catalog_moderation.moderator_request_events AS review
    ON review.request_id = request.id AND review.event IN ('approved', 'rejected')
  WHERE (p_request_id IS NOT NULL AND request.id = p_request_id)
     OR (p_request_id IS NULL AND (
       (p_status = 'pending' AND request.status = 'pending'
         AND (p_cursor_at IS NULL OR (request.created_at, request.id) > (p_cursor_at, p_cursor_id)))
       OR (p_status <> 'pending' AND request.status <> 'pending'
         AND (p_status = 'history' OR request.status = p_status)
         AND (p_cursor_at IS NULL OR (request.resolved_at, request.id) < (p_cursor_at, p_cursor_id)))
     ))
  ORDER BY CASE WHEN p_status = 'pending' THEN request.created_at END,
    CASE WHEN p_status = 'pending' THEN request.id END,
    request.resolved_at DESC, request.id DESC
  LIMIT p_limit;
END;
$$;

CREATE FUNCTION public.review_moderator_request(
  p_request_id uuid, p_decision text, p_expected_revision bigint, p_reason text, p_internal_note text DEFAULT NULL
)
RETURNS TABLE (request_id uuid, request_status text, decision_applied boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  target uuid;
  current_status text;
  revision bigint;
  reason_text text := regexp_replace(coalesce(p_reason, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  note_text text := nullif(regexp_replace(coalesce(p_internal_note, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  decision_at timestamptz;
BEGIN
  PERFORM catalog_moderation.require_moderator_request_reviewer();
  IF p_request_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected')
     OR p_expected_revision IS NULL OR p_expected_revision < 0
     OR char_length(reason_text) NOT BETWEEN 1 AND 500 OR char_length(note_text) > 500 THEN
    RAISE EXCEPTION 'Provide a request, a decision, the access revision, and a reason (1–500 characters).'
      USING ERRCODE = '22023';
  END IF;

  SELECT request.applicant_id INTO target FROM catalog_moderation.moderator_requests AS request
  WHERE request.id = p_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Moderator request not found.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM catalog_moderation.lock_moderator_decision_accounts(target);
  PERFORM catalog_moderation.require_moderator_request_reviewer();
  SELECT request.status INTO current_status FROM catalog_moderation.moderator_requests AS request
  WHERE request.id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Moderator request not found.' USING ERRCODE = 'P0002';
  END IF;
  IF current_status <> 'pending' THEN
    RETURN QUERY SELECT p_request_id, current_status, false;
    RETURN;
  END IF;

  SELECT access.revision INTO revision FROM public.catalog_moderator_access AS access WHERE access.user_id = target;
  IF coalesce(revision, 0) <> p_expected_revision THEN
    RAISE EXCEPTION 'Moderator access changed. Refresh before retrying.' USING ERRCODE = '40001';
  END IF;
  IF p_decision = 'approved' THEN
    IF NOT catalog_moderation.can_approve_moderator_applicant(target) THEN
      RAISE EXCEPTION 'The applicant is no longer eligible for moderator access.' USING ERRCODE = '42501';
    END IF;
    PERFORM catalog_moderation.write_moderator_access(target, true, p_expected_revision, reason_text, p_request_id);
  END IF;

  decision_at := clock_timestamp();
  UPDATE catalog_moderation.moderator_requests AS request
  SET status = p_decision, resolved_at = decision_at,
    rejection_reason = CASE WHEN p_decision = 'rejected' THEN reason_text ELSE NULL END
  WHERE request.id = p_request_id;
  INSERT INTO catalog_moderation.moderator_request_events
    (request_id, event, actor_id, occurred_at, decision_reason, internal_note)
  VALUES (p_request_id, p_decision, auth.uid(), decision_at, reason_text, note_text);

  RETURN QUERY SELECT p_request_id, p_decision, true;
END;
$$;

REVOKE ALL ON FUNCTION public.count_pending_moderator_requests(),
  public.list_admin_moderator_requests(text, timestamptz, uuid, integer, uuid),
  public.review_moderator_request(uuid, text, bigint, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.count_pending_moderator_requests(),
  public.list_admin_moderator_requests(text, timestamptz, uuid, integer, uuid),
  public.review_moderator_request(uuid, text, bigint, text, text)
  TO authenticated;
