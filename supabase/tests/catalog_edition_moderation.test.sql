BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(19);

INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data)
VALUES
  ('37000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'moderation-admin@example.test', '{"role":"admin"}'),
  ('37000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'moderation-reader@example.test', '{}');

INSERT INTO public.documents (id, title, author, category, origin, visibility, source_identity, file_storage_path)
VALUES
  ('37000000-0000-4000-8000-000000000003', 'Moderation fixture', 'Author', 'Fiction', 'catalog_import', 'shared', 'moderation:edition:epub', 'catalog/moderation-fixture.epub'),
  ('37000000-0000-4000-8000-000000000004', 'Other format', 'Author', 'Fiction', 'catalog_import', 'shared', 'moderation:edition:pdf', 'catalog/moderation-fixture.pdf');

INSERT INTO storage.objects (bucket_id, name)
VALUES ('documents', 'catalog/moderation-fixture.epub');
INSERT INTO public.document_library_memberships (user_id, document_id)
VALUES ('37000000-0000-4000-8000-000000000002', '37000000-0000-4000-8000-000000000003');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '37000000-0000-4000-8000-000000000002', true);
SELECT set_config('request.jwt.claims', '{"sub":"37000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SELECT throws_ok($$SELECT public.set_catalog_edition_state('moderation:edition:epub', 'active', 'blocked', 'reason')$$, '42501', NULL, 'reader cannot block an edition');
SELECT throws_ok($$SELECT * FROM public.list_catalog_edition_states()$$, '42501', NULL, 'reader cannot list private moderation reasons');

SELECT set_config('request.jwt.claim.sub', '37000000-0000-4000-8000-000000000001', true);
SELECT set_config('request.jwt.claims', '{"sub":"37000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is(public.set_catalog_edition_state('moderation:edition:epub', 'active', 'unlisted', 'reason'), 'unlisted', 'administrator can unlist');
SELECT throws_ok($$SELECT public.set_catalog_edition_state('moderation:edition:epub', 'active', 'blocked', 'reason')$$, '40001', NULL, 'outdated decision cannot overwrite another action');

SELECT set_config('request.jwt.claim.sub', '37000000-0000-4000-8000-000000000002', true);
SELECT set_config('request.jwt.claims', '{"sub":"37000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SELECT is((SELECT count(*) FROM public.documents WHERE source_identity = 'moderation:edition:epub'), 1::bigint, 'unlisting preserves authorized access');

SELECT set_config('request.jwt.claim.sub', '37000000-0000-4000-8000-000000000001', true);
SELECT set_config('request.jwt.claims', '{"sub":"37000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is((SELECT memberships FROM public.get_catalog_deletion_cleanup_impact('37000000-0000-4000-8000-000000000003')),
  1::bigint, 'deletion preview counts retained memberships');
SELECT is((SELECT storage_objects FROM public.get_catalog_deletion_cleanup_impact('37000000-0000-4000-8000-000000000003')),
  1::bigint, 'deletion preview counts unshared storage paths');
SELECT is(public.set_catalog_edition_state('moderation:edition:epub', 'unlisted', 'blocked', 'reason'), 'blocked', 'administrator can block');
SELECT is((SELECT state FROM public.list_catalog_edition_states() WHERE source_identity = 'moderation:edition:epub'), 'blocked', 'administrator can review state');

SELECT set_config('request.jwt.claim.sub', '37000000-0000-4000-8000-000000000002', true);
SELECT set_config('request.jwt.claims', '{"sub":"37000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SELECT is((SELECT count(*) FROM public.documents WHERE source_identity = 'moderation:edition:epub'), 0::bigint, 'blocked document metadata is unavailable');
SELECT is((SELECT count(*) FROM public.documents WHERE source_identity = 'moderation:edition:pdf'), 1::bigint, 'another format keeps its access');
SELECT is((SELECT count(*) FROM storage.objects WHERE name = 'catalog/moderation-fixture.epub'), 0::bigint, 'blocked storage grants fail');
SELECT is((SELECT summary->>'title' FROM public.get_locked_document_summaries() AS summary
  WHERE summary->>'id' = '37000000-0000-4000-8000-000000000003'), 'Unavailable catalog edition', 'saved membership receives a redacted summary');
SELECT throws_ok($$SELECT * FROM public.get_catalog_deletion_cleanup_impact('37000000-0000-4000-8000-000000000003')$$,
  '42501', NULL, 'readers cannot inspect administrator cleanup counts');
SELECT throws_ok($$INSERT INTO public.document_library_memberships (document_id)
  VALUES ('37000000-0000-4000-8000-000000000003')$$, '42501', NULL, 'blocked collection additions fail');

RESET ROLE;
SELECT is(public.restricted_catalog_feed_editions(ARRAY['moderation:edition:epub','moderation:edition:pdf']),
  ARRAY['moderation:edition:epub'], 'feed contract filters only the restricted edition');
DELETE FROM public.documents WHERE source_identity = 'moderation:edition:epub';
SELECT throws_ok($$INSERT INTO public.documents (title, author, category, origin, visibility, source_identity)
  VALUES ('Recreated edition', 'Author', 'Fiction', 'catalog_import', 'shared', 'moderation:edition:epub')$$,
  '42501', NULL, 'restriction survives deleting and re-importing the catalog row');
SELECT is((SELECT count(*) FROM catalog_moderation.history WHERE source_identity = 'moderation:edition:epub'),
  2::bigint, 'one history event for each effective state change');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '37000000-0000-4000-8000-000000000001', true);
SELECT set_config('request.jwt.claims', '{"sub":"37000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is(public.set_catalog_edition_state('moderation:edition:epub', 'blocked', 'active', 'restore'),
  'active', 'administrator can restore a restriction after global deletion');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
