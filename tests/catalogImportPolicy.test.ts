import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseCatalogFeed } from '../src/domain/catalog.ts';
import { getCatalogSourceIdentity } from '../supabase/functions/opds-fetch/catalog_identity.ts';
import { visibleCatalogEditions } from '../supabase/functions/opds-fetch/catalog_moderation.ts';
import { getCatalogImportPolicy } from '../supabase/functions/opds-fetch/import_policy.ts';

const standardEbooks = new URL('https://standardebooks.org/feeds/atom/new-releases');
const title = 'https://standardebooks.org/ebooks/david-hume/an-enquiry-concerning-the-principles-of-morals';
const edition = new URL(title + '/downloads/david-hume_an-enquiry-concerning-the-principles-of-morals.epub?source=feed');

describe('catalog import sources', () => {
  it('accepts a Standard Ebooks release with the publisher’s public-domain rights and file', () => {
    const policy = getCatalogImportPolicy(standardEbooks);
    assert.ok(policy);
    assert.equal(policy.allowsRights('Public domain in the United States. Users located outside of the United States must check their local laws.'), true);
    assert.equal(policy.allowsBook(edition, title), true);
    assert.equal(policy.allowsRights('Copyright held by the publisher.'), false);
  });

  it('restricts Standard Ebooks to the public feed and the named title’s EPUB files', () => {
    const policy = getCatalogImportPolicy(standardEbooks);
    assert.ok(policy);
    assert.equal(getCatalogImportPolicy(new URL('/feeds/opds', standardEbooks)), undefined);
    assert.equal(policy.allowsBook(edition, title + '-different'), false);
    assert.equal(policy.allowsBook(new URL('/elsewhere/book.epub', standardEbooks), title), false);
    assert.equal(policy.allowsBook(new URL(edition.href.replace('standardebooks.org', 'example.com')), title), false);
    assert.equal(policy.allowsBook(new URL(edition.href.replace('?source=feed', '?other=feed')), title), false);
  });

  it('preserves Gutenberg’s existing public-domain requirements', () => {
    const policy = getCatalogImportPolicy(new URL('https://m.gutenberg.org/ebooks.opds/'));
    assert.ok(policy);
    assert.equal(policy.allowsRights('Public domain in the USA.'), true);
    assert.equal(policy.allowsRights('Copyrighted. Public domain in the USA does not apply.'), false);
    assert.equal(policy.allowsBook(new URL('https://www.gutenberg.org/ebooks/1342.epub3.images'), '1342'), true);
    assert.equal(policy.allowsBook(edition, '1342'), false);
  });
});

describe('Unglue.it CC0 EPUB imports', () => {
  const feed = 'https://unglue.it/api/opds/epub/cc0/';
  const work = 'https://unglue.it/api/id/work/123/';
  const edition = new URL('https://unglue.it/download_ebook/1145/?feed=opds');
  const link = {
    rel: 'http://opds-spec.org/acquisition/open-access',
    type: 'application/epub+zip',
    rights: 'CC0',
  };

  it('requires an explicit CC0 open access EPUB for the matched enclosure', () => {
    const policy = getCatalogImportPolicy(new URL(feed + '?order_by=newest&page=2'));
    assert.ok(policy);
    assert.equal(policy.allowsBook(edition, work), true);
    assert.equal(policy.allowsRights('', link), true);
    assert.equal(policy.allowsRights('CC0'), false);
    assert.equal(policy.allowsRights('', { ...link, rights: 'CC-BY' }), false);
    assert.equal(policy.allowsRights('', { ...link, rel: 'http://opds-spec.org/acquisition/borrow' }), false);
    assert.equal(policy.allowsRights('', { ...link, type: 'application/pdf' }), false);
    assert.equal(getCatalogImportPolicy(new URL('https://unglue.it/api/opds/')), undefined);
  });

  it('only follows approved HTTPS Internet Archive EPUB locations after verifying the publisher link', () => {
    const policy = getCatalogImportPolicy(new URL(feed));
    assert.ok(policy?.allowsBookRedirect);
    const file = new URL('https://archive.org/download/Persuasion_HarryT/Persuasion.epub');
    assert.equal(policy.allowsBook(file, work), false);
    assert.equal(policy.allowsBookRedirect(file), true);
    assert.equal(policy.allowsBookRedirect(new URL('https://ia800123.us.archive.org/12/items/item-name/EPUB/book.epub')), true);
    assert.equal(policy.allowsBookRedirect(new URL('https://dn790009.ca.archive.org/0/items/Persuasion_HarryT/Persuasion.epub')), true);
    assert.equal(policy.allowsBookRedirect(new URL('https://dn760109.eu.archive.org/0/items/Persuasion_HarryT/Persuasion.epub')), true);
    assert.equal(policy.allowsBookRedirect(new URL('https://dn760109.eu.archive.org.example.com/0/items/Persuasion_HarryT/Persuasion.epub')), false);
    assert.equal(policy.allowsBookRedirect(new URL('http://dn760109.eu.archive.org/0/items/Persuasion_HarryT/Persuasion.epub')), false);
    assert.equal(policy.allowsBookRedirect(new URL('https://archive.org/details/Persuasion_HarryT')), false);
    assert.equal(policy.allowsBookRedirect(new URL('https://example.com/download/book/book.epub')), false);
  });
});

it('accepts the Google Books front-cover URL published by Unglue.it', () => {
  const policy = getCatalogImportPolicy(new URL('https://unglue.it/api/opds/epub/cc0/'));
  assert.ok(policy?.allowsCover);
  const cover = new URL('https://encrypted.google.com/books?id=kFIuzFqHvuAC&printsec=frontcover&img=1&zoom=5');
  assert.equal(policy.allowsCover(cover), true);
  assert.equal(policy.allowsCover(new URL(cover.href + '&next=https://example.com')), false);
  assert.equal(policy.allowsCover(new URL(cover.href.replace('encrypted.google.com', 'example.com'))), false);
});


it('marks only visible, importable, already-shared editions in the catalog feed', async () => {
  const books = ['101', '102', '103', '104'].map(id => ({
    id,
    title: `Book ${id}`,
    downloadUrl: `https://www.gutenberg.org/ebooks/${id}.pdf`,
    downloadType: 'application/pdf',
    importable: id !== '104',
  }));
  const identities = books.map(book => getCatalogSourceIdentity(book.id, new URL(book.downloadUrl), 'pdf'));
  const restrict = async () => [identities[2]];
  const result = await visibleCatalogEditions(books, restrict, async candidates => {
    assert.deepEqual(candidates, identities.slice(0, 2));
    return [identities[0]];
  });
  const read = (feed: typeof result) => parseCatalogFeed({ books: feed }).books
    .map(book => [book.id, book.sharedEdition]);
  assert.deepEqual(read(result), [['101', true], ['102', false], ['104', false]]);
  assert.deepEqual(read(await visibleCatalogEditions(books, restrict)), [['101', false], ['102', false], ['104', false]]);
});
