-- Run as the project operator. Substitute the verified Auth user UUID first.
-- RETURNING must identify exactly the intended account.
UPDATE auth.users
SET raw_app_meta_data = jsonb_set(
  coalesce(raw_app_meta_data, '{}'::jsonb), '{role}', '"admin"'::jsonb
)
WHERE id = 'VERIFIED_AUTH_USER_UUID'::uuid
  AND jsonb_typeof(coalesce(raw_app_meta_data, '{}'::jsonb)) = 'object'
  AND (raw_app_meta_data->'role' IS NULL
       OR raw_app_meta_data->>'role' IN ('user', 'admin'))
RETURNING id, raw_app_meta_data->>'role' AS role;
