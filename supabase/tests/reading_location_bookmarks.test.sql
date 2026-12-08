BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(24);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
VALUES
 ('71000000-0000-4000-8000-000000000001','authenticated','authenticated','bookmark-a@example.test','',now(),now()),
 ('71000000-0000-4000-8000-000000000002','authenticated','authenticated','bookmark-b@example.test','',now(),now());

INSERT INTO public.documents (id, title, author, category, uploaded_by, origin, visibility, file_format)
VALUES
 ('72000000-0000-4000-8000-000000000001','Shared PDF','QA','Tests','71000000-0000-4000-8000-000000000002','user_upload','shared','pdf'),
 ('72000000-0000-4000-8000-000000000002','Private EPUB','QA','Tests','71000000-0000-4000-8000-000000000001','user_upload','private','epub'),
 ('72000000-0000-4000-8000-000000000003','Private TXT','QA','Tests','71000000-0000-4000-8000-000000000001','user_upload','private','txt'),
 ('72000000-0000-4000-8000-000000000004','Other private PDF','QA','Tests','71000000-0000-4000-8000-000000000002','user_upload','private','pdf');

INSERT INTO public.bookmarks (user_id, document_id)
VALUES ('71000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000001');
INSERT INTO public.document_library_memberships (user_id, document_id)
VALUES ('71000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000001');

SELECT ok(NOT has_table_privilege('anon','public.reading_location_bookmarks','SELECT'), 'guest cannot list bookmarks');
SELECT ok(NOT has_any_column_privilege('anon','public.reading_location_bookmarks','INSERT'), 'guest cannot create bookmarks');
SELECT is((SELECT count(*) FROM public.reading_location_bookmarks),0::bigint,'legacy whole-book bookmarks have no invented locations');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000001',true);

SELECT lives_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, pdf_page)
VALUES ('72000000-0000-4000-8000-000000000001','pdf',2),
       ('72000000-0000-4000-8000-000000000001','pdf',8)$$, 'a reader can save two pages of the same PDF');
SELECT lives_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, epub_cfi)
VALUES ('72000000-0000-4000-8000-000000000002','epub','epubcfi(/6/2!/4/' || repeat('x', 4000) || ')')$$,
 'long CFIs fit the deduplication index');
SELECT lives_ok($$INSERT INTO public.reading_location_bookmarks
  (document_id, format, epub_cfi, epub_chapter, epub_chapter_progress)
VALUES ('72000000-0000-4000-8000-000000000002','epub','epubcfi(/6/4!/4/2:10)',2,.2),
       ('72000000-0000-4000-8000-000000000002','epub','epubcfi(/6/4!/4/4:20)',2,.55)$$,
 'a reader can save two labeled locations in one EPUB chapter');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks
  (document_id, format, epub_cfi, epub_chapter, epub_chapter_progress)
VALUES ('72000000-0000-4000-8000-000000000002','epub','epubcfi(/6/4!/4/2:10)',2,.25)$$,
 '23505',NULL,'changing the label does not create a duplicate CFI');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks
  (document_id, format, epub_cfi, epub_chapter, epub_chapter_progress)
VALUES ('72000000-0000-4000-8000-000000000002','epub','epubcfi(/6/4!/4/6:10)',2,1.25)$$,
 '23514',NULL,'chapter progress outside the range is rejected');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks
  (document_id, format, epub_cfi, epub_chapter)
VALUES ('72000000-0000-4000-8000-000000000002','epub','epubcfi(/6/4!/4/6:10)',2)$$,
 '23514',NULL,'a chapter label requires its percentage');
SELECT lives_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, txt_chapter_index, txt_chapter_progress)
VALUES ('72000000-0000-4000-8000-000000000003','txt',2,.5)$$, 'a TXT bookmark saves a chapter and relative position');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, pdf_page)
VALUES ('72000000-0000-4000-8000-000000000001','pdf',2)$$, '23505',NULL,'duplicate location is rejected');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, txt_chapter_index, txt_chapter_progress)
VALUES ('72000000-0000-4000-8000-000000000003','txt',2,.50)$$, '23505',NULL,'numerically equivalent TXT locations deduplicate');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, txt_chapter_index, txt_chapter_progress)
VALUES ('72000000-0000-4000-8000-000000000003','txt',2,1.5)$$, '23514',NULL,'out-of-range TXT fraction is rejected');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, pdf_page, epub_cfi)
VALUES ('72000000-0000-4000-8000-000000000001','pdf',2,'epubcfi(/6/2)')$$, '23514',NULL,'mixed-format payload is rejected');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, pdf_page)
VALUES ('72000000-0000-4000-8000-000000000003','pdf',3)$$, '42501',NULL,'bookmark format must match the actual document');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, pdf_page)
VALUES ('72000000-0000-4000-8000-000000000004','pdf',3)$$, '42501',NULL,'inaccessible document cannot acquire a bookmark');
SELECT throws_ok($$INSERT INTO public.reading_location_bookmarks (user_id, document_id, format, pdf_page)
VALUES ('71000000-0000-4000-8000-000000000002','72000000-0000-4000-8000-000000000001','pdf',3)$$,
 '42501',NULL,'client cannot assign a different bookmark owner');

SELECT set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000002',true);
SELECT is((SELECT count(*) FROM public.reading_location_bookmarks),0::bigint,'another reader cannot list the first account bookmarks');
WITH deleted AS (DELETE FROM public.reading_location_bookmarks RETURNING id)
SELECT is((SELECT count(*) FROM deleted),0::bigint,
 'another reader cannot delete the first account bookmarks');
SELECT lives_ok($$INSERT INTO public.reading_location_bookmarks (document_id, format, pdf_page)
VALUES ('72000000-0000-4000-8000-000000000001','pdf',2)$$,'another reader can save the same location independently');

RESET ROLE;
UPDATE public.documents SET visibility = 'private' WHERE id = '72000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000001',true);
SELECT is((SELECT count(*) FROM public.documents WHERE id = '72000000-0000-4000-8000-000000000001'),0::bigint,
 'location bookmarks do not grant access to private book metadata');
WITH deleted AS (
  DELETE FROM public.reading_location_bookmarks WHERE pdf_page = 2 RETURNING id
)
SELECT is((SELECT count(*) FROM deleted),1::bigint,'reader can remove own bookmark after access is revoked');
SELECT is((SELECT count(*) FROM public.reading_location_bookmarks WHERE pdf_page = 8),1::bigint,'removing one location preserves another');
SELECT is((SELECT count(*) FROM public.document_library_memberships),1::bigint,'location writes leave legacy library membership intact');

SELECT * FROM finish();
ROLLBACK;
