-- Read the same effective policy for attempt, reservation, publication, and reader decisions.

CREATE OR REPLACE FUNCTION public.record_catalog_import_attempt(p_user_id uuid)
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
  SELECT * INTO STRICT policy FROM catalog_moderation.effective_import_policy(moment);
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

CREATE OR REPLACE FUNCTION public.reserve_catalog_import(p_user_id uuid, p_identity text, p_request_id uuid DEFAULT NULL)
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
  next_slot timestamptz;
  account_bytes bigint;
  global_bytes bigint;
  storage_used bigint;
  allowance integer;
  handoff_bytes constant integer := 65536;
BEGIN
  PERFORM pg_advisory_xact_lock(20261212, 38);
  moment := clock_timestamp();
  cutoff := moment - interval '24 hours';
  SELECT * INTO STRICT policy FROM catalog_moderation.effective_import_policy(moment);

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

  SELECT count(*) INTO published_count
  FROM catalog_moderation.import_reservations WHERE user_id = p_user_id AND published_at > cutoff;
  IF published_count + account_active >= policy.account_daily_imports THEN
    IF published_count >= policy.account_daily_imports THEN
      SELECT published_at + interval '24 hours' INTO next_slot
      FROM catalog_moderation.import_reservations WHERE user_id = p_user_id AND published_at > cutoff
      ORDER BY published_at DESC OFFSET (policy.account_daily_imports - 1) LIMIT 1;
    END IF;
    RETURN jsonb_build_object('status', 'allowance', 'retry_after',
      greatest(15, ceil(extract(epoch FROM next_slot - moment))::integer));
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

CREATE OR REPLACE FUNCTION public.publish_reserved_catalog_import(p_id uuid, p_user_id uuid, p_document jsonb, p_restore_id uuid DEFAULT NULL)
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
    )) INTO STRICT remaining FROM catalog_moderation.effective_import_policy(moment) AS policy;
    published := published || jsonb_build_object('remainingDailyImports', remaining);
  END IF;
  RETURN published;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_catalog_import_allowance()
RETURNS TABLE (imported bigint, daily_limit integer, remaining bigint, retry_after_seconds integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  moment timestamptz := statement_timestamp();
  cutoff timestamptz := moment - interval '24 hours';
  allowance integer;
  published_count bigint;
  next_slot timestamptz;
BEGIN
  IF actor IS NULL OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Catalog import allowance requires an admitted account.' USING ERRCODE = '42501';
  END IF;

  SELECT policy.account_daily_imports INTO STRICT allowance
  FROM catalog_moderation.effective_import_policy(moment) AS policy;

  SELECT count(*) INTO published_count FROM catalog_moderation.import_reservations
  WHERE user_id = actor AND published_at > cutoff;

  IF published_count >= allowance THEN
    -- If the limit was lowered, several earlier imports may need to expire first.
    SELECT published_at + interval '24 hours' INTO next_slot
    FROM catalog_moderation.import_reservations
    WHERE user_id = actor AND published_at > cutoff
    ORDER BY published_at DESC OFFSET (allowance - 1) LIMIT 1;
  END IF;

  RETURN QUERY SELECT published_count, allowance, greatest(0, allowance - published_count),
    ceil(extract(epoch FROM next_slot - moment))::integer;
END;
$$;
