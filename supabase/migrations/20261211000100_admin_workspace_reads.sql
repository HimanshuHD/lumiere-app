-- Read only the Auth fields needed for the administrator workspace.
CREATE FUNCTION public.get_admin_workspace_summary()
RETURNS TABLE (
  registered_users bigint,
  catalog_moderators bigint,
  canonical_catalog_documents bigint,
  unlisted_editions bigint,
  blocked_editions bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;

  -- Registered includes unconfirmed and invited Auth accounts, but excludes anonymous sessions.
  RETURN QUERY
  WITH users AS (
    SELECT count(*) AS registered,
      count(*) FILTER (
        WHERE access.enabled AND (account.raw_app_meta_data->>'role') IS DISTINCT FROM 'admin'
      ) AS moderators
    FROM auth.users AS account
    LEFT JOIN public.catalog_moderator_access AS access ON access.user_id = account.id
    WHERE NOT account.is_anonymous
  ), catalog AS (
    SELECT count(*) AS canonical
    FROM public.documents
    WHERE origin = 'catalog_import' AND visibility = 'shared'
  ), restrictions AS (
    -- Restrictions can survive deletion of a canonical document.
    SELECT count(*) FILTER (WHERE state = 'unlisted') AS unlisted,
      count(*) FILTER (WHERE state = 'blocked') AS blocked
    FROM catalog_moderation.editions
  )
  SELECT users.registered, users.moderators, catalog.canonical, restrictions.unlisted, restrictions.blocked
  FROM users CROSS JOIN catalog CROSS JOIN restrictions;
END;
$$;

CREATE FUNCTION public.list_admin_workspace_users(
  p_search text DEFAULT '',
  p_role text DEFAULT NULL,
  p_after_user_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  user_id uuid,
  display_name text,
  email text,
  created_at timestamptz,
  catalog_role text,
  moderator_revision bigint,
  can_manage_moderator_access boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  search_term text := lower(btrim(coalesce(p_search, '')));
BEGIN
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF length(p_search) > 100 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
     OR p_role NOT IN ('admin', 'catalog_moderator', 'user') THEN
    RAISE EXCEPTION 'Provide a search of up to 100 characters, a valid role and a page size from 1 to 100.'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT account.id, identity.display_name, account.email::text, account.created_at,
    identity.catalog_role, coalesce(access.revision, 0),
    identity.trusted_role IS NULL OR identity.trusted_role = 'user'
  FROM auth.users AS account
  LEFT JOIN public.profiles AS profile ON profile.id = account.id
  LEFT JOIN public.catalog_moderator_access AS access ON access.user_id = account.id
  CROSS JOIN LATERAL (
    SELECT left(coalesce(nullif(btrim(profile.full_name), ''),
      nullif(btrim(account.raw_user_meta_data->>'full_name'), ''),
      nullif(btrim(account.raw_user_meta_data->>'name'), '')), 200) AS display_name,
      account.raw_app_meta_data->>'role' AS trusted_role,
      CASE
        WHEN account.raw_app_meta_data->>'role' = 'admin' THEN 'admin'
        WHEN access.enabled THEN 'catalog_moderator'
        ELSE 'user'
      END AS catalog_role
  ) AS identity
  WHERE NOT account.is_anonymous
    AND (p_after_user_id IS NULL OR account.id > p_after_user_id)
    AND (p_role IS NULL OR identity.catalog_role = p_role)
    AND (search_term = '' OR strpos(lower(account.email), search_term) > 0
      OR strpos(lower(identity.display_name), search_term) > 0)
  ORDER BY account.id
  LIMIT p_limit;
END;
$$;

CREATE FUNCTION public.list_admin_moderator_access_history(
  p_target uuid,
  p_before_revision bigint DEFAULT NULL,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  operation_id uuid,
  actor_id uuid,
  revision bigint,
  previously_enabled boolean,
  enabled boolean,
  reason text,
  changed_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT public.is_catalog_admin() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF p_target IS NULL OR p_before_revision <= 0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Provide a target account, a positive revision cursor and a page size from 1 to 100.'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT event.operation_id, event.actor_id, event.revision, event.previously_enabled,
    event.enabled, event.reason, event.changed_at
  FROM public.catalog_moderator_audit AS event
  WHERE event.target_id = p_target
    AND (p_before_revision IS NULL OR event.revision < p_before_revision)
  ORDER BY event.revision DESC
  LIMIT p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_workspace_summary(),
  public.list_admin_workspace_users(text, text, uuid, integer),
  public.list_admin_moderator_access_history(uuid, bigint, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_admin_workspace_summary(),
  public.list_admin_workspace_users(text, text, uuid, integer),
  public.list_admin_moderator_access_history(uuid, bigint, integer)
  TO authenticated;
