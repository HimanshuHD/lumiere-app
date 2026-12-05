import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchCatalogDownload } from '../supabase/functions/opds-fetch/catalog_download.ts';
import { getCatalogImportPolicy, unglueCc0Feed } from '../supabase/functions/opds-fetch/import_policy.ts';

const title = 'https://standardebooks.org/ebooks/edgar-rice-burroughs/the-cave-girl';
const enclosure = new URL(title + '/downloads/edgar-rice-burroughs_the-cave-girl.epub?source=feed');
const standardPolicy = getCatalogImportPolicy(new URL('https://standardebooks.org/feeds/atom/new-releases'))!;
const unglue = getCatalogImportPolicy(new URL(unglueCc0Feed))!;
const unglueEnclosure = new URL('https://unglue.it/download_ebook/2466/?feed=opds');
const unglueFile = 'https://files.unglue.it/ebf/8dcccbfec7b6228c1c180bbad10a919e.epub';
const token = '1796443227.' + 'd'.repeat(64);
const handoff = enclosure.pathname + '?download-token=' + token;
const dns = async () => ['93.184.215.14'];

function downloadPage(target: string) {
  return new Response(`<html><head><meta content="0; url=${target}" http-equiv="refresh" /></head></html>`, {
    headers: { 'Content-Type': 'application/xhtml+xml; charset=utf-8' },
  });
}

test('Standard Ebooks follows a single publisher-issued handoff for the exact feed file', async () => {
  const requests: string[] = [];
  const result = await fetchCatalogDownload(enclosure, {}, {
    resolveDns: dns,
    isAllowedUrl: url => standardPolicy.allowsBook(url, title),
    fetcher: async url => {
      requests.push(url.href);
      return requests.length === 1 ? downloadPage(handoff) : new Response('download bytes');
    },
  });
  assert.deepEqual(requests, [enclosure.href, enclosure.origin + handoff]);
  assert.equal(await result.response.text(), 'download bytes');
});

test('Standard Ebooks rejects a handoff for a different file or provider', async () => {
  for (const candidate of [handoff.replace('the-cave-girl.epub', 'another.epub'), 'https://elsewhere.com' + handoff]) {
    let requests = 0;
    await assert.rejects(fetchCatalogDownload(enclosure, {}, {
      resolveDns: dns,
      isAllowedUrl: url => standardPolicy.allowsBook(url, title),
      fetcher: async () => {
        requests++;
        return downloadPage(candidate);
      },
    }), /recognized download handoff/);
    assert.equal(requests, 1);
  }
});

test('Unglue.it follows the observed provider file redirect with the normal URL checks', async () => {
  const requests: string[] = [];
  const allowed = (url: URL) => unglue.allowsBook(url, 'https://unglue.it/api/id/work/140713/') ||
    unglue.allowsBookRedirect?.(url) === true;
  const result = await fetchCatalogDownload(unglueEnclosure, {}, {
    resolveDns: dns,
    isAllowedUrl: allowed,
    fetcher: async url => {
      requests.push(url.href);
      return requests.length === 1
        ? new Response(null, { status: 302, headers: { Location: unglueFile } })
        : new Response('download bytes');
    },
  });
  assert.deepEqual(requests, [unglueEnclosure.href, unglueFile]);
  assert.equal(await result.response.text(), 'download bytes');
  assert.equal(allowed(new URL(unglueFile.replace('/ebf/', '/other/'))), false);
  assert.equal(allowed(new URL(unglueFile.replace('files.unglue.it', 'files.unglue.it.example.com'))), false);
});
