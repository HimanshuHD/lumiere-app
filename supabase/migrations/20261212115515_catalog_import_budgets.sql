-- The Edge Function verifies the caller and catalog entry before reserving a download.
CREATE TABLE catalog_moderation.import_budget_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  paused boolean NOT NULL DEFAULT false,
  account_daily_imports integer NOT NULL DEFAULT 10 CHECK (account_daily_imports > 0),
  account_concurrency integer NOT NULL DEFAULT 1 CHECK (account_concurrency > 0),
  global_concurrency integer NOT NULL DEFAULT 3 CHECK (global_concurrency > 0),
  account_attempts integer NOT NULL DEFAULT 20 CHECK (account_attempts > 0),
  global_attempts integer NOT NULL DEFAULT 120 CHECK (global_attempts > 0),
  account_daily_bytes bigint NOT NULL DEFAULT 335544320 CHECK (account_daily_bytes > 0),
  global_daily_bytes bigint NOT NULL DEFAULT 2147483648 CHECK (global_daily_bytes > 0),
  additional_storage_bytes bigint NOT NULL DEFAULT 1073741824 CHECK (additional_storage_bytes > 0)
);

INSERT INTO catalog_moderation.import_budget_policy DEFAULT VALUES;

CREATE TABLE catalog_moderation.import_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  attempted_at timestamptz NOT NULL
);
CREATE INDEX import_attempts_time ON catalog_moderation.import_attempts (attempted_at);

CREATE TABLE catalog_moderation.import_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  source_identity text NOT NULL,
  request_id uuid,
  reserved_file_bytes integer NOT NULL CHECK (reserved_file_bytes > 0),
  reserved_network_bytes integer NOT NULL CHECK (reserved_network_bytes >= reserved_file_bytes),
  expires_at timestamptz NOT NULL,
  bytes_received bigint CHECK (bytes_received >= 0),
  storage_path text UNIQUE,
  storage_bytes integer NOT NULL DEFAULT 0 CHECK (storage_bytes >= 0),
  finished_at timestamptz,
  published_at timestamptz
);
CREATE INDEX import_reservations_request ON catalog_moderation.import_reservations (user_id, request_id)
  WHERE request_id IS NOT NULL;
CREATE INDEX import_reservations_expiry ON catalog_moderation.import_reservations (expires_at);
CREATE INDEX import_reservations_account_publication ON catalog_moderation.import_reservations (user_id, published_at)
  WHERE published_at IS NOT NULL;

ALTER TABLE catalog_moderation.import_budget_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_moderation.import_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_moderation.import_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_moderation.import_budget_policy, catalog_moderation.import_attempts,
  catalog_moderation.import_reservations FROM PUBLIC, anon, authenticated;

-- A cleanup job may see an upload intent before the writer finishes. Wait for its lease
-- and a buffer for a storage request that was still in flight when the worker stopped.
ALTER TABLE public.document_lifecycle_recovery
  ADD COLUMN cleanup_not_before timestamptz NOT NULL DEFAULT '-infinity';

CREATE FUNCTION public.record_catalog_import_attempt(p_user_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  policy catalog_moderation.import_budget_policy;
  moment timestamptz;
  cutoff timestamptz;
  account_count bigint;
  global_count bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(20261212, 38);
  moment := clock_timestamp();
  cutoff := moment - interval '5 minutes';
  SELECT * INTO STRICT policy FROM catalog_moderation.import_budget_policy WHERE singleton;
  DELETE FROM catalog_moderation.import_attempts WHERE attempted_at <= cutoff;
  SELECT count(*) FILTER (WHERE user_id = p_user_id), count(*)
    INTO account_count, global_count FROM catalog_moderation.import_attempts;
  IF account_count >= policy.account_attempts OR global_count >= policy.global_attempts THEN
    RETURN 300;
  END IF;
  INSERT INTO catalog_moderation.import_attempts (user_id, attempted_at) VALUES (p_user_id, moment);
  RETURN 0;
END;
$$;

CREATE FUNCTION public.reserve_catalog_import(p_user_id uuid, p_identity text, p_request_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  policy catalog_moderation.import_budget_policy;
  moment timestamptz;
  cutoff timestamptz;
  lease catalog_moderation.import_reservations;
  account_active bigint;
  global_active bigint;
  edition_active boolean;
  published_count bigint;
  oldest_publish timestamptz;
  account_bytes bigint;
  global_bytes bigint;
  storage_used bigint;
  allowance integer;
  handoff_bytes constant integer := 65536;
BEGIN
  PERFORM pg_advisory_xact_lock(20261212, 38);
  moment := clock_timestamp();
  cutoff := moment - interval '24 hours';
  SELECT * INTO STRICT policy FROM catalog_moderation.import_budget_policy WHERE singleton;

  IF public.catalog_import_edition_state(p_identity) <> 'active' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF EXISTS (SELECT 1 FROM public.documents WHERE origin = 'catalog_import' AND source_identity = p_identity) THEN
    RETURN jsonb_build_object('status', 'reuse');
  END IF;
  IF p_request_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM catalog_moderation.import_reservations
    WHERE user_id = p_user_id AND request_id = p_request_id
      AND (source_identity <> p_identity OR published_at IS NOT NULL)
  ) THEN
    RETURN jsonb_build_object('status', 'request_conflict');
  END IF;
  IF policy.paused THEN
    RETURN jsonb_build_object('status', 'paused');
  END IF;

  SELECT
    count(*) FILTER (WHERE user_id = p_user_id),
    count(*),
    coalesce(bool_or(source_identity = p_identity), false)
  INTO account_active, global_active, edition_active
  FROM catalog_moderation.import_reservations WHERE finished_at IS NULL AND expires_at > moment;

  IF edition_active OR account_active >= policy.account_concurrency THEN
    RETURN jsonb_build_object('status', CASE WHEN edition_active THEN 'edition_busy' ELSE 'account_busy' END, 'retry_after', 15);
  END IF;
  IF global_active >= policy.global_concurrency THEN
    RETURN jsonb_build_object('status', 'capacity', 'retry_after', 30);
  END IF;

  SELECT count(*), min(published_at) INTO published_count, oldest_publish
  FROM catalog_moderation.import_reservations WHERE user_id = p_user_id AND published_at > cutoff;
  IF published_count + account_active >= policy.account_daily_imports THEN
    RETURN jsonb_build_object('status', 'allowance', 'retry_after',
      greatest(15, ceil(extract(epoch FROM oldest_publish + interval '24 hours' - moment))::integer));
  END IF;

  -- Keep interrupted downloads charged for a full window from expiry, even if the worker
  -- never reported its bytes. Storage is released only after both references and objects are gone.
  UPDATE catalog_moderation.import_reservations AS row
    SET storage_bytes = 0
    WHERE row.storage_bytes > 0 AND row.expires_at + interval '5 minutes' <= moment
      AND NOT EXISTS (SELECT 1 FROM storage.objects AS object
        WHERE object.bucket_id = 'documents' AND object.name = row.storage_path)
      AND NOT EXISTS (SELECT 1 FROM public.documents AS d
        WHERE d.file_storage_path = row.storage_path OR d.cover_storage_path = row.storage_path);
  DELETE FROM catalog_moderation.import_reservations
    WHERE expires_at <= cutoff AND coalesce(finished_at, expires_at) <= cutoff AND storage_bytes = 0;

  SELECT coalesce(sum(coalesce(bytes_received, reserved_network_bytes)) FILTER (WHERE user_id = p_user_id), 0),
         coalesce(sum(coalesce(bytes_received, reserved_network_bytes)), 0)
  INTO account_bytes, global_bytes FROM catalog_moderation.import_reservations
  WHERE coalesce(finished_at, expires_at) > cutoff;
  SELECT coalesce(sum(CASE WHEN storage_path IS NULL AND finished_at IS NULL AND expires_at > moment
    THEN reserved_file_bytes ELSE storage_bytes END), 0)
  INTO storage_used FROM catalog_moderation.import_reservations;

  IF policy.account_daily_bytes - account_bytes <= handoff_bytes THEN
    RETURN jsonb_build_object('status', 'byte_budget');
  END IF;
  allowance := greatest(0, least(
    30 * 1024 * 1024,
    policy.account_daily_bytes - account_bytes - handoff_bytes,
    policy.global_daily_bytes - global_bytes - handoff_bytes,
    policy.additional_storage_bytes - storage_used
  ));
  IF allowance = 0 THEN
    RETURN jsonb_build_object('status', 'capacity');
  END IF;

  INSERT INTO catalog_moderation.import_reservations
    (user_id, source_identity, request_id, reserved_file_bytes, reserved_network_bytes, expires_at)
  VALUES (p_user_id, p_identity, p_request_id, allowance, allowance + handoff_bytes, moment + interval '15 minutes')
  RETURNING * INTO lease;
  RETURN jsonb_build_object('status', 'reserved', 'id', lease.id, 'file_bytes', lease.reserved_file_bytes);
END;
$$;

CREATE FUNCTION public.prepare_catalog_import_upload(p_id uuid, p_user_id uuid, p_format text, p_file_bytes integer, p_received bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE lease catalog_moderation.import_reservations;
BEGIN
  PERFORM pg_advisory_xact_lock(20261212, 38);
  SELECT * INTO STRICT lease FROM catalog_moderation.import_reservations WHERE id = p_id AND user_id = p_user_id;
  IF lease.finished_at IS NOT NULL OR lease.expires_at <= clock_timestamp()
    OR lease.storage_path IS NOT NULL OR p_format IS NULL OR p_format NOT IN ('epub', 'pdf')
    OR p_file_bytes IS NULL OR p_received IS NULL OR p_file_bytes NOT BETWEEN 1 AND lease.reserved_file_bytes
    OR p_received NOT BETWEEN p_file_bytes AND lease.reserved_network_bytes THEN
    RAISE EXCEPTION 'The catalog import reservation is unavailable.' USING ERRCODE = 'PT409';
  END IF;
  lease.storage_path := 'catalog/' || lease.id::text || '.' || p_format;
  INSERT INTO public.document_lifecycle_recovery
    (user_id, operation_id, storage_path, failure_stage, status, cleanup_not_before)
  VALUES (p_user_id, p_id, lease.storage_path, 'catalog-import', 'reconciliation_pending', lease.expires_at + interval '5 minutes');
  UPDATE catalog_moderation.import_reservations SET storage_path = lease.storage_path, storage_bytes = p_file_bytes,
    bytes_received = p_received WHERE id = p_id;
  RETURN lease.storage_path;
END;
$$;

CREATE FUNCTION public.publish_reserved_catalog_import(p_id uuid, p_user_id uuid, p_document jsonb, p_restore_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  lease catalog_moderation.import_reservations;
  published jsonb;
  remaining integer;
  moment timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(20261212, 38);
  moment := clock_timestamp();
  SELECT * INTO STRICT lease FROM catalog_moderation.import_reservations WHERE id = p_id AND user_id = p_user_id;
  IF lease.finished_at IS NOT NULL OR lease.expires_at <= moment OR lease.storage_path IS NULL
    OR (p_document ->> 'source_identity') IS DISTINCT FROM lease.source_identity
    OR (p_document ->> 'file_storage_path') IS DISTINCT FROM lease.storage_path THEN
    RAISE EXCEPTION 'The catalog import reservation is unavailable.' USING ERRCODE = 'PT409';
  END IF;

  -- Existing publication triggers recheck edition moderation and serialize with decisions.
  published := public.publish_catalog_import(p_document, p_user_id, p_restore_id);
  IF published IS NOT NULL THEN
    UPDATE catalog_moderation.import_reservations SET finished_at = moment, published_at = moment WHERE id = p_id;
    DELETE FROM public.document_lifecycle_recovery
      WHERE user_id = p_user_id AND operation_id = p_id AND storage_path = lease.storage_path;
    SELECT greatest(0, policy.account_daily_imports - (
      SELECT count(*) FROM catalog_moderation.import_reservations
      WHERE user_id = p_user_id AND published_at > moment - interval '24 hours'
    )) INTO STRICT remaining FROM catalog_moderation.import_budget_policy AS policy WHERE singleton;
    published := published || jsonb_build_object('remainingDailyImports', remaining);
  END IF;
  RETURN published;
END;
$$;

CREATE FUNCTION public.finish_catalog_import(p_id uuid, p_user_id uuid, p_received bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(20261212, 38);
  UPDATE catalog_moderation.import_reservations
    SET finished_at = clock_timestamp(), bytes_received = greatest(coalesce(bytes_received, 0), p_received)
    WHERE id = p_id AND user_id = p_user_id AND finished_at IS NULL AND expires_at > clock_timestamp();
END;
$$;

REVOKE ALL ON FUNCTION public.record_catalog_import_attempt(uuid), public.reserve_catalog_import(uuid, text, uuid),
  public.prepare_catalog_import_upload(uuid, uuid, text, integer, bigint),
  public.publish_reserved_catalog_import(uuid, uuid, jsonb, uuid), public.finish_catalog_import(uuid, uuid, bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_catalog_import_attempt(uuid), public.reserve_catalog_import(uuid, text, uuid),
  public.prepare_catalog_import_upload(uuid, uuid, text, integer, bigint),
  public.publish_reserved_catalog_import(uuid, uuid, jsonb, uuid), public.finish_catalog_import(uuid, uuid, bigint)
  TO service_role;

-- SQL Editor operators can inspect aggregate usage without exposing the ledger via PostgREST.
CREATE VIEW catalog_moderation.import_budget_usage WITH (security_invoker = true) AS
SELECT
  (SELECT count(*) FROM catalog_moderation.import_attempts
    WHERE attempted_at > now() - interval '5 minutes') AS recent_attempts,
  count(*) FILTER (WHERE published_at > now() - interval '24 hours') AS daily_publications,
  count(*) FILTER (WHERE finished_at IS NULL AND expires_at > now()) AS active_reservations,
  count(*) FILTER (WHERE published_at IS NULL AND coalesce(finished_at, expires_at) > now() - interval '24 hours'
    AND (finished_at IS NOT NULL OR expires_at <= now())) AS daily_failed_or_expired,
  coalesce(sum(coalesce(bytes_received, reserved_network_bytes)) FILTER (
    WHERE coalesce(finished_at, expires_at) > now() - interval '24 hours'), 0) AS daily_accounted_bytes,
  coalesce(sum(storage_bytes), 0) AS charged_storage_bytes,
  (SELECT count(*) FROM public.document_lifecycle_recovery
    WHERE failure_stage = 'catalog-import' AND status IN ('cleanup_pending', 'reconciliation_pending')) AS cleanup_pending
FROM catalog_moderation.import_reservations;
REVOKE ALL ON catalog_moderation.import_budget_usage FROM PUBLIC, anon, authenticated;
