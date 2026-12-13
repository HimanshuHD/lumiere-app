CREATE TABLE catalog_moderation.import_policy_controls (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision bigint NOT NULL DEFAULT 0,
  override_limits jsonb,
  override_expires_at timestamptz,
  CHECK ((override_limits IS NULL) = (override_expires_at IS NULL))
);
INSERT INTO catalog_moderation.import_policy_controls DEFAULT VALUES;

CREATE TABLE catalog_moderation.import_policy_audit (
  revision bigint PRIMARY KEY,
  actor uuid NOT NULL,
  changed_at timestamptz NOT NULL,
  action text NOT NULL,
  reason text NOT NULL,
  before_policy jsonb NOT NULL,
  after_policy jsonb NOT NULL
);
ALTER TABLE catalog_moderation.import_policy_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_moderation.import_policy_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_moderation.import_policy_controls, catalog_moderation.import_policy_audit FROM PUBLIC, anon, authenticated;

CREATE FUNCTION catalog_moderation.effective_import_policy(p_at timestamptz)
RETURNS catalog_moderation.import_budget_policy
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT jsonb_populate_record(policy,
    CASE WHEN controls.override_expires_at > p_at THEN controls.override_limits ELSE '{}'::jsonb END
  )
  FROM catalog_moderation.import_budget_policy AS policy
  JOIN catalog_moderation.import_policy_controls AS controls USING (singleton)
  WHERE policy.singleton;
$$;

CREATE FUNCTION catalog_moderation.import_policy_snapshot(p_at timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'revision', controls.revision,
    'base', to_jsonb(policy) - 'singleton',
    'effective', to_jsonb(catalog_moderation.effective_import_policy(p_at)) - 'singleton',
    'override', CASE WHEN controls.override_expires_at > p_at THEN jsonb_build_object(
      'limits', controls.override_limits, 'expires_at', controls.override_expires_at) END
  )
  FROM catalog_moderation.import_budget_policy AS policy
  JOIN catalog_moderation.import_policy_controls AS controls USING (singleton)
  WHERE policy.singleton;
$$;

DROP FUNCTION public.get_admin_catalog_import_policy();
CREATE FUNCTION public.get_admin_catalog_import_policy()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_catalog_admin() OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;

  RETURN catalog_moderation.import_policy_snapshot(statement_timestamp()) ||
    jsonb_build_object('as_of', statement_timestamp(), 'audit', coalesce((
      SELECT jsonb_agg(to_jsonb(entry) ORDER BY entry.revision DESC)
      FROM (SELECT * FROM catalog_moderation.import_policy_audit ORDER BY revision DESC LIMIT 20) AS entry
    ), '[]'::jsonb));
END;
$$;

CREATE FUNCTION catalog_moderation.validate_import_policy_limits(p_policy catalog_moderation.import_budget_policy)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
BEGIN
  IF p_policy.account_concurrency > p_policy.global_concurrency
    OR p_policy.account_attempts > p_policy.global_attempts
    OR p_policy.account_daily_bytes > p_policy.global_daily_bytes THEN
    RAISE EXCEPTION 'An account limit cannot exceed its corresponding project limit.' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE FUNCTION public.change_admin_catalog_import_policy(
  p_revision bigint, p_action text, p_reason text, p_limits jsonb DEFAULT '{}'::jsonb, p_minutes integer DEFAULT NULL
)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  moment timestamptz;
  controls catalog_moderation.import_policy_controls;
  base catalog_moderation.import_budget_policy;
  before_policy jsonb;
  after_policy jsonb;
  reason text := regexp_replace(p_reason, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  setting record;
BEGIN
  IF actor IS NULL OR NOT public.is_catalog_admin() OR NOT public.pilot_access_allowed() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF reason IS NULL OR char_length(reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Enter a reason of 1 to 500 characters.' USING ERRCODE = '22023';
  END IF;

  -- Policy writes and import decisions share the same transaction lock.
  PERFORM pg_advisory_xact_lock(20261212, 38);
  moment := clock_timestamp();
  SELECT * INTO STRICT controls FROM catalog_moderation.import_policy_controls WHERE singleton;
  IF controls.revision IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'The policy changed. Refresh it before saving.' USING ERRCODE = 'PT409';
  END IF;
  SELECT * INTO STRICT base FROM catalog_moderation.import_budget_policy WHERE singleton FOR UPDATE;
  before_policy := catalog_moderation.import_policy_snapshot(moment);

  IF jsonb_typeof(p_limits) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Provide a valid set of limits.' USING ERRCODE = '22023';
  END IF;
  FOR setting IN SELECT * FROM jsonb_each(p_limits) LOOP
    IF NOT ((to_jsonb(base) - 'singleton' - 'paused') ? setting.key)
      OR jsonb_typeof(setting.value) IS DISTINCT FROM 'number'
      OR setting.value::text !~ '^[1-9][0-9]*$' THEN
      RAISE EXCEPTION 'Provide positive whole numbers for supported limits.' USING ERRCODE = '22023';
    END IF;
    IF setting.value::text::numeric > (CASE
      WHEN setting.key LIKE '%bytes' THEN 9007199254740991 ELSE 2147483647 END) THEN
      RAISE EXCEPTION 'A limit is too large.' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF p_action = 'save' AND p_limits <> '{}'::jsonb AND p_minutes IS NULL THEN
    base := jsonb_populate_record(base, p_limits);
  ELSIF p_action = 'override' AND p_limits <> '{}'::jsonb AND p_minutes BETWEEN 1 AND 10080 THEN
    controls.override_limits := p_limits;
    controls.override_expires_at := moment + make_interval(mins => p_minutes);
  ELSIF p_action IN ('pause', 'resume', 'end_override') AND p_limits = '{}'::jsonb AND p_minutes IS NULL THEN
    IF p_action = 'end_override' THEN
      IF controls.override_expires_at IS NULL OR controls.override_expires_at <= moment THEN
        RAISE EXCEPTION 'The override already ended. Refresh the policy.' USING ERRCODE = 'PT409';
      END IF;
      controls.override_limits := NULL;
      controls.override_expires_at := NULL;
    ELSE
      base.paused := p_action = 'pause';
    END IF;
  ELSE
    RAISE EXCEPTION 'Choose a valid policy change. An override must last 1 to 10,080 minutes.' USING ERRCODE = '22023';
  END IF;

  IF p_action IN ('save', 'override') THEN
    PERFORM catalog_moderation.validate_import_policy_limits(base);
    IF controls.override_expires_at > moment THEN
      PERFORM catalog_moderation.validate_import_policy_limits(jsonb_populate_record(base, controls.override_limits));
    END IF;
  END IF;
  UPDATE catalog_moderation.import_budget_policy SET
    paused = base.paused, account_daily_imports = base.account_daily_imports,
    account_concurrency = base.account_concurrency, global_concurrency = base.global_concurrency,
    account_attempts = base.account_attempts, global_attempts = base.global_attempts,
    account_daily_bytes = base.account_daily_bytes, global_daily_bytes = base.global_daily_bytes,
    additional_storage_bytes = base.additional_storage_bytes
  WHERE singleton;
  UPDATE catalog_moderation.import_policy_controls SET revision = controls.revision + 1,
    override_limits = controls.override_limits, override_expires_at = controls.override_expires_at
  WHERE singleton RETURNING revision INTO controls.revision;

  after_policy := catalog_moderation.import_policy_snapshot(moment);
  INSERT INTO catalog_moderation.import_policy_audit
    (revision, actor, changed_at, action, reason, before_policy, after_policy)
  VALUES (controls.revision, actor, moment, p_action, reason, before_policy, after_policy);
  RETURN controls.revision;
END;
$$;

REVOKE ALL ON FUNCTION catalog_moderation.effective_import_policy(timestamptz),
  catalog_moderation.import_policy_snapshot(timestamptz),
  catalog_moderation.validate_import_policy_limits(catalog_moderation.import_budget_policy)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_admin_catalog_import_policy(),
  public.change_admin_catalog_import_policy(bigint, text, text, jsonb, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_admin_catalog_import_policy(),
  public.change_admin_catalog_import_policy(bigint, text, text, jsonb, integer) TO authenticated;
