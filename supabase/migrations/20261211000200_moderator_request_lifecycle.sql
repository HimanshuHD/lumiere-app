CREATE TABLE catalog_moderation.moderator_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 20 AND 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz,
  rejection_reason text,
  UNIQUE (applicant_id, submission_id),
  CHECK ((status = 'pending') = (resolved_at IS NULL)),
  CHECK ((status = 'rejected') = (rejection_reason IS NOT NULL))
);

CREATE UNIQUE INDEX moderator_requests_one_pending
  ON catalog_moderation.moderator_requests (applicant_id) WHERE status = 'pending';
CREATE INDEX moderator_requests_applicant_history
  ON catalog_moderation.moderator_requests (applicant_id, created_at DESC, id DESC);
CREATE INDEX moderator_requests_rejection_cooldown
  ON catalog_moderation.moderator_requests (applicant_id, resolved_at DESC) WHERE status = 'rejected';

CREATE TABLE catalog_moderation.moderator_request_events (
  request_id uuid NOT NULL REFERENCES catalog_moderation.moderator_requests(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('submitted', 'cancelled', 'approved', 'rejected')),
  actor_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL,
  PRIMARY KEY (request_id, event)
);

ALTER TABLE catalog_moderation.moderator_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_moderation.moderator_request_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_moderation.moderator_requests, catalog_moderation.moderator_request_events
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION catalog_moderation.require_moderator_request_account()
RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF NOT public.pilot_access_allowed() OR NOT EXISTS (
    SELECT 1 FROM auth.users AS account WHERE account.id = actor AND NOT account.is_anonymous
  ) THEN
    RAISE EXCEPTION 'A registered, admitted account is required.' USING ERRCODE = '42501';
  END IF;
  RETURN actor;
END;
$$;

CREATE FUNCTION catalog_moderation.moderator_request_availability(p_actor uuid, p_now timestamptz)
RETURNS TABLE (availability text, next_eligible_at timestamptz, pending_request_id uuid)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
DECLARE
  -- Keep request policy in one place for both the Profile read and the submit operation.
  cooldown CONSTANT interval := interval '168 hours';
  rolling_window CONSTANT interval := interval '720 hours';
  request_limit CONSTANT integer := 3;
  pending_id uuid;
  rejected_at timestamptz;
  revoked_at timestamptz;
  cooldown_until timestamptz;
  window_until timestamptz;
  available_at timestamptz;
BEGIN
  IF public.current_catalog_role() <> 'user' OR EXISTS (
    SELECT 1 FROM auth.users AS account WHERE account.id = p_actor
      AND coalesce(account.raw_app_meta_data->>'role', 'user') <> 'user'
  ) THEN
    RETURN QUERY SELECT 'ineligible'::text, NULL::timestamptz, NULL::uuid;
    RETURN;
  END IF;

  SELECT request.id INTO pending_id
  FROM catalog_moderation.moderator_requests AS request
  WHERE request.applicant_id = p_actor AND request.status = 'pending';
  IF FOUND THEN
    RETURN QUERY SELECT 'pending'::text, NULL::timestamptz, pending_id;
    RETURN;
  END IF;

  SELECT request.resolved_at INTO rejected_at
  FROM catalog_moderation.moderator_requests AS request
  WHERE request.applicant_id = p_actor AND request.status = 'rejected'
  ORDER BY request.resolved_at DESC LIMIT 1;
  SELECT event.changed_at INTO revoked_at
  FROM public.catalog_moderator_audit AS event
  WHERE event.target_id = p_actor AND NOT event.enabled
  ORDER BY event.revision DESC LIMIT 1;
  cooldown_until := greatest(rejected_at, revoked_at) + cooldown;

  SELECT request.created_at + rolling_window INTO window_until
  FROM catalog_moderation.moderator_requests AS request
  WHERE request.applicant_id = p_actor AND request.created_at > p_now - rolling_window
  ORDER BY request.created_at DESC, request.id DESC
  OFFSET request_limit - 1 LIMIT 1;

  available_at := greatest(cooldown_until, window_until);
  IF available_at > p_now THEN
    RETURN QUERY SELECT CASE WHEN available_at = cooldown_until THEN 'cooldown' ELSE 'rate_limited' END,
      available_at, NULL::uuid;
  ELSE
    RETURN QUERY SELECT 'eligible'::text, NULL::timestamptz, NULL::uuid;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION catalog_moderation.require_moderator_request_account(),
  catalog_moderation.moderator_request_availability(uuid, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.get_moderator_request_availability()
RETURNS TABLE (availability text, next_eligible_at timestamptz, pending_request_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT state.*
  FROM catalog_moderation.moderator_request_availability(
    catalog_moderation.require_moderator_request_account(), statement_timestamp()
  ) AS state;
$$;

CREATE FUNCTION public.list_my_moderator_requests(
  p_before_created_at timestamptz DEFAULT NULL,
  p_before_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  request_id uuid, status text, reason text, created_at timestamptz,
  resolved_at timestamptz, rejection_reason text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  actor uuid := catalog_moderation.require_moderator_request_account();
BEGIN
  IF (p_before_created_at IS NULL) <> (p_before_id IS NULL)
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Provide both cursor values and a page size from 1 to 100.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY SELECT request.id, request.status, request.reason, request.created_at,
    request.resolved_at, request.rejection_reason
  FROM catalog_moderation.moderator_requests AS request
  WHERE request.applicant_id = actor
    AND (p_before_created_at IS NULL OR (request.created_at, request.id) < (p_before_created_at, p_before_id))
  ORDER BY request.created_at DESC, request.id DESC
  LIMIT p_limit;
END;
$$;

CREATE FUNCTION public.submit_moderator_request(p_submission_id uuid, p_reason text)
RETURNS TABLE (request_id uuid, request_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  actor uuid := auth.uid();
  reason_text text := regexp_replace(coalesce(p_reason, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  current_time_at timestamptz;
  existing catalog_moderation.moderator_requests%ROWTYPE;
  eligibility record;
  new_request_id uuid;
BEGIN
  -- Match the account lock used by the grant workflow before checking eligibility.
  PERFORM 1 FROM auth.users WHERE id = actor FOR UPDATE;
  PERFORM catalog_moderation.require_moderator_request_account();
  IF p_submission_id IS NULL OR char_length(reason_text) NOT BETWEEN 20 AND 500 THEN
    RAISE EXCEPTION 'Provide a submission ID and a reason from 20 to 500 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT request.* INTO existing FROM catalog_moderation.moderator_requests AS request
  WHERE request.applicant_id = actor AND request.submission_id = p_submission_id;
  IF FOUND THEN
    IF existing.reason <> reason_text THEN
      RAISE EXCEPTION 'This submission ID already belongs to a different request.' USING ERRCODE = '22023';
    END IF;
    RETURN QUERY SELECT existing.id, existing.status;
    RETURN;
  END IF;

  current_time_at := clock_timestamp();
  SELECT state.* INTO eligibility
  FROM catalog_moderation.moderator_request_availability(actor, current_time_at) AS state;
  IF eligibility.availability = 'ineligible' THEN
    RAISE EXCEPTION 'This account is ineligible to request moderator access.' USING ERRCODE = '42501';
  ELSIF eligibility.availability = 'pending' THEN
    RAISE EXCEPTION 'This account already has a pending moderator request.' USING ERRCODE = '23505';
  ELSIF eligibility.availability <> 'eligible' THEN
    RAISE EXCEPTION 'The account must wait before requesting moderator access.' USING ERRCODE = 'P0001',
      DETAIL = eligibility.next_eligible_at::text;
  END IF;

  INSERT INTO catalog_moderation.moderator_requests (applicant_id, submission_id, reason, created_at)
  VALUES (actor, p_submission_id, reason_text, current_time_at)
  RETURNING id INTO new_request_id;
  INSERT INTO catalog_moderation.moderator_request_events (request_id, event, actor_id, occurred_at)
  VALUES (new_request_id, 'submitted', actor, current_time_at);
  RETURN QUERY SELECT new_request_id, 'pending'::text;
END;
$$;

CREATE FUNCTION public.cancel_moderator_request(p_request_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  actor uuid := auth.uid();
  current_status text;
  cancelled_at timestamptz;
BEGIN
  PERFORM 1 FROM auth.users WHERE id = actor FOR UPDATE;
  PERFORM catalog_moderation.require_moderator_request_account();
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'A request ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT request.status INTO current_status FROM catalog_moderation.moderator_requests AS request
  WHERE request.id = p_request_id AND request.applicant_id = actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Moderator request not found.' USING ERRCODE = 'P0002';
  END IF;
  IF current_status <> 'pending' THEN
    RETURN current_status;
  END IF;

  cancelled_at := clock_timestamp();
  UPDATE catalog_moderation.moderator_requests
  SET status = 'cancelled', resolved_at = cancelled_at WHERE id = p_request_id;
  INSERT INTO catalog_moderation.moderator_request_events (request_id, event, actor_id, occurred_at)
  VALUES (p_request_id, 'cancelled', actor, cancelled_at);
  RETURN 'cancelled';
END;
$$;

REVOKE ALL ON FUNCTION public.get_moderator_request_availability(),
  public.list_my_moderator_requests(timestamptz, uuid, integer),
  public.submit_moderator_request(uuid, text), public.cancel_moderator_request(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_moderator_request_availability(),
  public.list_my_moderator_requests(timestamptz, uuid, integer),
  public.submit_moderator_request(uuid, text), public.cancel_moderator_request(uuid)
  TO authenticated;
