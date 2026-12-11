-- Preserve the Users API arguments and add the pending request link to each row.
DROP FUNCTION public.list_admin_workspace_users(text, text, uuid, integer);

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
  can_manage_moderator_access boolean,
  pending_moderator_request_id uuid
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
    identity.trusted_role IS NULL OR identity.trusted_role = 'user',
    pending.id
  FROM auth.users AS account
  LEFT JOIN public.profiles AS profile ON profile.id = account.id
  LEFT JOIN public.catalog_moderator_access AS access ON access.user_id = account.id
  LEFT JOIN catalog_moderation.moderator_requests AS pending
    ON pending.applicant_id = account.id AND pending.status = 'pending'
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

REVOKE ALL ON FUNCTION public.list_admin_workspace_users(text, text, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_admin_workspace_users(text, text, uuid, integer) TO authenticated;
