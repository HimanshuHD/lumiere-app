// Isolated integration smoke test. All Supabase traffic is mocked; no real account is used.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdf, epub } from './fixtures.mjs';
import { launchBrowser } from './diagnostics.mjs';
import { createServer } from 'vite';
const userId = '81000000-0000-4000-8000-000000000001';
const api = 'http://127.0.0.1:54321';
process.env.VITE_SUPABASE_URL = api;
process.env.VITE_SUPABASE_ANON_KEY = 'browser-contract-test-key';
const seeds = JSON.parse(readFileSync(new URL('../../supabase/seeds/demo.sql', import.meta.url),'utf8').split('$demo_stories$')[1]);
const docs = seeds.map(story => ({...story, origin:'demo',visibility:'shared',uploaded_by:null,file_format:'txt',file_url:null,file_storage_path:null,cover_url:null,chapter_count:story.chapters.length}));
let profile = {full_name:'Architecture QA',avatar_url:null};
let references = [];
const firstBookmark = '83000000-0000-4000-8000-000000000001';
const progress = new Map();
let failBookmark = false;
let imports = 0;
let failAllowanceOnce = false;
let allowanceResponses = [];
let standardPages = 0;
let gutenbergPages = 0;
const { promise: gutenbergPageReady, resolve: releaseGutenbergPage } = Promise.withResolvers();
let membershipWrites = 0;
const memberships = new Set(seeds.map(story => story.id));
const catalogDoc = {...docs[0],id:'82000000-0000-4000-8000-000000000099',title:'Deterministic import',origin:'catalog_import',source_identity:'project-gutenberg:999:pdf',file_format:'pdf',file_storage_path:'catalog/qa.pdf',chapters:[]};
const errors = [];
const server = await createServer({server:{host:'127.0.0.1',port:0},plugins:[{name:'architecture-fixtures',configureServer:fixtures}]});
function fixtures(server) { server.middlewares.use(async (req,res,next) => {
  if (req.url === '/qa.pdf' || req.url === '/qa.epub') { res.setHeader('Content-Type',req.url.endsWith('pdf')?'application/pdf':'application/epub+zip'); res.end(req.url.endsWith('pdf')?pdf:epub); return; }
  if (req.url !== '/__architecture-qa') return next();
  const html = `<html><body><div id="root"></div><script type="module">
    import React, {useState,useCallback} from 'react';
    import {createRoot} from 'react-dom/client';
    import {PdfViewer} from '/src/components/PdfViewer.tsx';
    import {useEpubController} from '/src/features/reader/epub/index.ts';
    import {defaultSettings} from '/src/domain/reader-preferences.ts';
    window.qaEvents=[];
    function Epub() {
      const onPosition=useCallback(p=>window.qaEvents.push(p),[]);
      const [settings,setSettings]=useState(defaultSettings);
      const c=useEpubController('/qa.epub',true,null,onPosition,settings);
      return React.createElement('section',null,
        React.createElement('div',{ref:c.epubViewerRef,style:{width:600,height:400}}),
        React.createElement('p',null,c.epubError|| (c.epubLoading?'EPUB loading':'EPUB ready')),
        React.createElement('button',{onClick:()=>c.turnEpubChapter('next')},'Next EPUB'),
        React.createElement('button',{onClick:()=>setSettings({...settings,fontSize:'large'})},'Larger EPUB'));
    }
    function QA() { const [mode,setMode]=useState('pdf'); return React.createElement(React.Fragment,null,
      React.createElement('button',{onClick:()=>setMode('epub')},'Switch EPUB'),
      mode==='pdf'?React.createElement(PdfViewer,{url:'/qa.pdf',title:'QA PDF',initialPosition:{version:1,format:'pdf',page:2,view:{mode:'manual',scale:1.3}},onPositionChange:p=>window.qaEvents.push(p)}):React.createElement(Epub)); }
    createRoot(document.getElementById('root')).render(React.createElement(QA));
  </script></body></html>`;
  res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,html));
}); }
await server.listen();
const port = server.httpServer.address().port;
const browser = await launchBrowser({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {}),
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
try {
  let context = await browser.newContext({viewport:{width:1280,height:900}});
  await context.addInitScript(({userId}) => {
    if (window !== window.top || location.protocol === 'about:') return;
    localStorage.setItem('sb-127-auth-token',JSON.stringify({access_token:'test-token',refresh_token:'test-refresh',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:{id:userId,email:'qa@example.test',user_metadata:{},app_metadata:{},aud:'authenticated',role:'authenticated'}}));
    localStorage.setItem('reader-settings',JSON.stringify({theme:'invalid',fontSize:'huge',lineSpacing:null}));
  },{userId});
  await context.route('https://covers.example.test/missing.jpg', route => route.abort());
  await context.route(`${api}/**`, async route => {
    const req=route.request(), url=new URL(req.url()), path=url.pathname;
    const body=req.postDataJSON?.();
    let data=[];
    if(path.includes('/storage/v1/object/sign/documents/catalog/qa.pdf')&&req.method()==='GET') return route.fulfill({contentType:'application/pdf',body:pdf});
    if(path.startsWith('/auth/v1/logout')) return route.fulfill({status:204});
    if(path.startsWith('/auth/v1/user')) data={id:userId,email:'qa@example.test',user_metadata:{},app_metadata:{}};
    else if (path.endsWith('/rpc/get_my_catalog_import_allowance')) {
      if (failAllowanceOnce) {
        failAllowanceOnce = false;
        return route.fulfill({ status: 503, json: { message: 'Synthetic allowance failure' } });
      }
      const imported = Math.min(imports, 1);
      data = allowanceResponses.shift() ?? {
        imported, daily_limit: 1, remaining: 1 - imported, retry_after_seconds: imported ? 3600 : null,
      };
    }
    else if(path.endsWith('/profiles')) { if(req.method()==='POST') profile={...profile,...body}; data=profile; }
    else if(path.endsWith('/documents')) {
      let rows=docs;
      const id=url.searchParams.get('id')?.replace('eq.','');
      if(id) rows=docs.filter(d=>d.id===id);
      if(url.searchParams.get('origin')==='eq.catalog_import') rows=rows.filter(d=>d.origin==='catalog_import');
      const select=url.searchParams.get('select');
      data=select==='*'?rows[0]:rows.map(({chapters: _chapters,...summary})=>summary);
    } else if(path.endsWith('/reading_location_bookmarks')) {
      if(req.method()==='POST') {
        if(failBookmark) return route.fulfill({status:403,json:{code:'42501',message:'Denied for regression test'}});
        const row={pdf_page:null,epub_cfi:null,txt_chapter_index:null,txt_chapter_progress:null,...body,id:references.length ? crypto.randomUUID() : firstBookmark,user_id:userId,
          location_version:1,created_at:new Date().toISOString()};
        references.unshift(row);
        return route.fulfill({status:201,body:''});
      } else if(req.method()==='DELETE') { references=references.filter(row=>url.searchParams.get('id')!==`eq.${row.id}`); }
      else data=references.map(r=>({...r,document:docs.find(d=>d.id===r.document_id)}));
    } else if(path.endsWith('/reading_progress')) data=[...progress.values()];
    else if(path.endsWith('/rpc/save_reading_position')) {
      const row={id:'progress',user_id:userId,document_id:body.p_document_id,position:body.p_position,chapter_index:body.p_chapter_index,scroll_percent:body.p_scroll_percent,revision:(progress.get(body.p_document_id)?.revision||0)+1,mutation_id:body.p_mutation_id,updated_at:new Date().toISOString()};
      progress.set(body.p_document_id,row);data={accepted:true,row};
    } else if(path.includes('/storage/v1/object/sign/')) {
      data={signedURL:`/object/sign/documents/catalog/qa.pdf?token=synthetic`};
    } else if(path.includes('/storage/v1/object/sign/documents/catalog/qa.pdf')) {
      return route.fulfill({contentType:'application/pdf',body:pdf});
    } else if(path.endsWith('/document_library_memberships')) {
      if(req.method()==='POST') { membershipWrites++; memberships.add(body.document_id); }
      data=[...memberships].map(document_id=>({document_id}));
    } else if(path.endsWith('/functions/v1/opds-fetch')) {
      if(req.method()==='POST') {
        imports++;
        if(!docs.some(d=>d.id===catalogDoc.id))docs.push(catalogDoc);
        if (imports === 2) {
          memberships.add(catalogDoc.id);
          return route.fulfill({json:{...catalogDoc, libraryMembershipAdded:true}});
        }
        return route.fulfill({json:catalogDoc});
      }
      if (url.searchParams.has('sources')) {
        return route.fulfill({json:{'https://catalog.feedbooks.com/catalog/index.atom':'Catalog returned HTTP 403.'}});
      }
      const feedUrl = url.searchParams.get('url');
      const standardBook = {
        id:'https://standardebooks.org/ebooks/jane-austen/pride-and-prejudice',
        title:'Pride and Prejudice',
        downloadUrl:'https://standardebooks.org/ebooks/jane-austen/pride-and-prejudice/downloads/jane-austen_pride-and-prejudice.epub?source=feed',
        downloadType:'application/epub+zip', importable:true, coverUrl:'https://covers.example.test/missing.jpg',
      };
      if (feedUrl?.includes('page=2')) {
        if (feedUrl.includes('gutenberg')) {
          gutenbergPages++;
          await gutenbergPageReady;
          return route.fulfill({json:{title:'Gutenberg page two',books:[{id:'1000',title:'Second Gutenberg result'}]}});
        }
        standardPages++;
        if (standardPages === 1) {
          await new Promise(resolve=>setTimeout(resolve,400));
          return route.fulfill({status:503,json:{error:'Synthetic page failure'}});
        }
        return route.fulfill({json:{
          title:'Page two',
          books:[standardBook,{id:'se-2',title:'Second Standard Ebooks result'}],
          nextUrl:feedUrl,
        }});
      }
      const slow=feedUrl?.includes('gutenberg');
      if(slow) await new Promise(resolve=>setTimeout(resolve,350));
      data={
        title:slow?'Project Gutenberg feed':'Current feed',
        books:slow?[
          {id:'999',title:'Deterministic import',author:'QA',downloadUrl:'https://www.gutenberg.org/ebooks/999.pdf',downloadType:'application/pdf',rights:'Public domain in the USA',sharedEdition:imports>0},
          {id:'998',title:'New quota edition',author:'QA',downloadUrl:'https://www.gutenberg.org/ebooks/998.pdf',downloadType:'application/pdf',rights:'Public domain in the USA'},
          ...Array.from({length:14}, (_, i) => ({id:`gutenberg-${i}`,title:`Gutenberg entry ${i}`})),
        ]:[standardBook],
        count:1,subtitle:'',
        nextUrl:slow?'https://www.gutenberg.org/ebooks/search.opds/?page=2':'https://standardebooks.org/test?page=2',
      };
    }
    await route.fulfill({json:data});
  });
  let page=await context.newPage();
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(60000);
  page.on('pageerror',error=>{ errors.push(error.message); console.error('Browser exception:',error.message); });
  await page.goto(`http://127.0.0.1:${port}`,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Architecture QA',exact:true}).waitFor();
  await page.getByRole('button',{name:'Start Reading',exact:true}).first().click();
  const bookmarkTrigger = page.getByRole('group',{name:'Reader controls',exact:true})
    .getByRole('button',{name:'Bookmarks',exact:true});
  // The reader holds confirmed cache state across failed writes and retries.
  await bookmarkTrigger.click();
  const bookmarkPanel = page.getByRole('complementary',{name:'Bookmarks',exact:true});
  await bookmarkPanel.getByText('No bookmarks in this book yet.').waitFor();
  failBookmark=true;
  await bookmarkPanel.getByRole('button',{name:/Save current location/}).click();
  await page.getByRole('alert').filter({hasText:'Could not save bookmark.'}).waitFor();
  failBookmark=false;
  await page.getByRole('button',{name:'Retry saving bookmark',exact:true}).click();
  await page.getByText('Bookmark saved.', { exact:true }).waitFor();
  await bookmarkPanel.getByRole('button',{name:/Remove bookmark: Chapter 1/}).waitFor();
  await bookmarkPanel.getByRole('button',{name:/^Saved/}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await bookmarkTrigger.evaluate(button => button === document.activeElement), true);
  await page.setViewportSize({width:1280,height:500});
  const readingArea = page.getByRole('region', {name:'Reading area',exact:true});
  await readingArea.locator('article').waitFor();
  await readingArea.evaluate(element => element.scrollTo(0, 600));
  await page.waitForFunction(()=>document.body.textContent.includes('Position saved'));
  const bookmarkedDocument = references[0].document_id;
  await page.getByRole('banner').getByRole('button',{name:'Next chapter',exact:true}).click();
  await page.waitForFunction(() => document.querySelector('.reader-page-number')?.textContent.includes('2 /'));
  await page.waitForFunction(() => document.body.textContent.includes('Position saved'));
  await page.getByRole('button',{name:'Back to library',exact:true}).click();
  await page.getByRole('button',{name:'Bookmarks',exact:true}).click();
  await page.getByRole('button',{name:/Open bookmark: Chapter 1/}).click();
  await page.waitForURL(`**/read/${bookmarkedDocument}/bookmark/${firstBookmark}`);
  await page.waitForFunction(() => document.querySelector('.reader-page-number')?.textContent.includes('1 /'));
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.reader-page-number')?.textContent.includes('1 /'));
  assert.equal(progress.get(bookmarkedDocument).position.chapterIndex, 1);
  await page.getByRole('button',{name:'Back to Bookmarks',exact:true}).click();
  const deleteBookmark = page.getByRole('button',{name:/Remove bookmark: Chapter 1/});
  await deleteBookmark.click();
  const confirmDelete = page.getByRole('dialog',{name:'Remove bookmark',exact:true});
  const cancelDelete = confirmDelete.getByRole('button',{name:'Cancel',exact:true});
  assert.equal(await cancelDelete.evaluate(button => button === document.activeElement), true);
  await cancelDelete.click();
  await confirmDelete.waitFor({state:'hidden'});
  assert.equal(await deleteBookmark.evaluate(button => button === document.activeElement), true);
  assert.equal(references.length, 1);
  await deleteBookmark.click();
  await confirmDelete.getByRole('button',{name:'Remove bookmark',exact:true}).click();
  await page.getByRole('heading',{name:'No bookmarks yet'}).waitFor();
  await page.goto(`http://127.0.0.1:${port}/read/${bookmarkedDocument}`);
  await page.waitForFunction(() => document.querySelector('.reader-page-number')?.textContent.includes('2 /'));
  await page.getByRole('button',{name:'Reader settings',exact:true}).click();
  await page.getByLabel('Typeface',{exact:true}).selectOption('sans');
  await page.getByRole('group',{name:'Reading width',exact:true}).getByRole('button',{name:'Narrow',exact:true}).click();
  await page.keyboard.press('Escape');
  await page.getByRole('group',{name:'TXT view controls'}).getByRole('button',{name:'Sepia',exact:true}).click();
  await readingArea.locator('article[data-typeface="sans"][data-reading-width="narrow"]').waitFor();
  assert.equal(await readingArea.getAttribute('data-reading-surface'),'sepia');
  // Explicit chapter navigation produces a typed TXT position.
  await page.getByRole('button',{name:'Previous chapter',exact:true}).click();
  const nextChapter=page.getByRole('button',{name:'Next chapter',exact:true});
  const saved = page.waitForResponse(response=>response.url().endsWith('/rpc/save_reading_position')&&response.request().postDataJSON().p_position.chapterIndex===1);
  await nextChapter.click();
  await saved;
  assert.ok([...progress.values()].some(row=>row.position.format==='txt'&&row.position.chapterIndex===1));
  await page.getByRole('button',{name:'Back to library',exact:true}).click();
  await page.setViewportSize({width:1280,height:900});
  await page.getByRole('button',{name:'Architecture QA',exact:true}).click();
  await page.getByRole('button',{name:'Profile',exact:true}).click();
  await page.locator('#root[inert]').waitFor({state:'detached'});
  await page.getByPlaceholder('Enter your full name').fill('Refactored Profile');
  await page.getByRole('button',{name:'Save Changes',exact:true}).click();
  await page.getByRole('button',{name:'Refactored Profile',exact:true}).waitFor();
  assert.equal(profile.full_name,'Refactored Profile');
  await page.getByPlaceholder('Enter new password').fill('abcdef');
  await page.getByPlaceholder('Confirm new password').fill('different');
  await page.getByRole('button',{name:'Update Password',exact:true}).click();
  await page.getByText('New passwords do not match.',{exact:true}).waitFor();
  await page.getByPlaceholder('Confirm new password').fill('abcdef');
  await page.getByRole('button',{name:'Update Password',exact:true}).click();
  await page.getByText('Password changed successfully.',{exact:true}).waitFor();
  // Preference parser repaired the invalid persisted fields without crashing the reader.
  const settings=await page.evaluate(()=>JSON.parse(localStorage.getItem('reader-settings')));
  assert.notEqual(settings.theme,'invalid');
  assert.notEqual(settings.fontSize,'huge');
  await page.getByRole('button',{name:'Import Books',exact:true}).click();
  const onlineLibrary = page.getByRole('button', { name: /Online Library/ });
  await onlineLibrary.getByText('0 imported · 1 of 1 left').waitFor();
  assert.equal(await onlineLibrary.getByRole('timer').count(), 0);
  failAllowanceOnce = true;
  await onlineLibrary.click();
  const onlineLibraryDialog = page.getByRole('dialog', { name: 'Online library' });
  await onlineLibraryDialog.getByText('Import allowance unavailable', { exact: true }).waitFor();
  await onlineLibraryDialog.getByRole('button', { name: 'Retry allowance' }).click();
  await onlineLibraryDialog.getByText('0 imported · 1 of 1 left').waitFor();
  assert.equal(await onlineLibraryDialog.getByRole('timer').count(), 0);
  await page.getByText('Catalog returned HTTP 403.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Browse Books',exact:true}).nth(2).isDisabled(),true);
  await page.getByRole('button',{name:'Browse Books',exact:true}).nth(0).click();
  await page.getByRole('button',{name:'Back to catalogs',exact:true}).click();
  await page.getByRole('button',{name:'Browse Books',exact:true}).nth(1).click();
  await page.getByRole('region',{name:'Standard Ebooks categories'}).waitFor();
  await page.getByRole('link',{name:/Browse by Subject/}).waitFor();
  assert.equal(standardPages,0);
  const modalPanel = page.getByRole('dialog', { name: 'Online library' }).locator(':scope > div').first();
  const panelBounds = await modalPanel.boundingBox();
  assert.ok(panelBounds);
  await page.getByRole('button',{name:/New Releases/}).click();
  await page.getByRole('heading',{name:'Current feed',exact:true}).waitFor();
  await page.getByText('Loading more entries…',{exact:true}).waitFor({state:'attached'});
  assert.deepEqual(await modalPanel.boundingBox(),panelBounds);
  assert.equal(await page.getByRole('heading',{name:'Project Gutenberg feed',exact:true}).count(),0);
  const download = page.getByRole('link',{name:'Download EPUB',exact:true});
  const modalCover = page.getByRole('dialog').locator('img[src^="/lumiere-book-cover.svg"]');
  await modalCover.waitFor();
  assert.match(await download.getAttribute('href'), /^https:\/\/standardebooks\.org\/.*\.epub/);
  await page.getByRole('button',{name:'Add to Library',exact:true}).waitFor();
  assert.equal(imports,0);
  await page.getByText('Synthetic page failure',{exact:true}).waitFor();
  assert.deepEqual(await modalPanel.boundingBox(),panelBounds);
  await page.getByRole('button',{name:'Retry loading more entries',exact:true}).click();
  await page.getByRole('heading',{name:'Second Standard Ebooks result',exact:true}).waitFor();
  assert.deepEqual(await modalPanel.boundingBox(),panelBounds);
  assert.equal(await page.getByRole('heading',{name:'Pride and Prejudice',exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'Next page',exact:true}).count(),0);
  assert.equal(standardPages,2);
  await page.getByRole('button',{name:'Back to catalogs',exact:true}).click();
  await page.getByRole('region',{name:'Standard Ebooks categories'}).waitFor();
  // Full UI import uses deterministic transport; repeated import reuses the canonical ID.
  await page.getByRole('button',{name:'Back to catalogs',exact:true}).click();
  await page.getByRole('button',{name:'Browse Books',exact:true}).nth(0).click();
  await page.getByRole('heading',{name:'Project Gutenberg feed',exact:true}).waitFor();
  await page.getByRole('heading',{name:'Deterministic import',exact:true}).waitFor();
  assert.equal(gutenbergPages,0);
  const lastExistingBook = page.getByRole('heading',{name:'Gutenberg entry 13',exact:true});
  const readViewport = (scrollToEnd = false) => lastExistingBook.evaluate((node, scrollToEnd) => {
    const list = node.closest('.overflow-y-auto');
    if (scrollToEnd) list.scrollTop = list.scrollHeight;
    const viewport = list.getBoundingClientRect();
    return {
      height: list.scrollHeight, top: list.scrollTop, viewportY: viewport.top,
      viewportHeight: viewport.height, rowY: node.getBoundingClientRect().top,
    };
  }, scrollToEnd);
  const beforeAppend = await readViewport(true);
  try {
    await page.getByText('Loading more entries…',{exact:true}).waitFor({state:'attached'});
    await page.waitForFunction(() => {
      const loader = document.querySelector('.catalog-page-loading');
      return loader && getComputedStyle(loader).opacity === '1';
    });
    const duringMore = await readViewport();
    assert.deepEqual(duringMore, beforeAppend, 'Shimmer should leave the list height, viewport and visible rows in place');
  } finally {
    releaseGutenbergPage();
  }
  await page.getByRole('heading',{name:'Second Gutenberg result',exact:true}).waitFor();
  const afterMore = await readViewport();
  assert.ok(afterMore.height > beforeAppend.height);
  assert.deepEqual({ ...afterMore, height: beforeAppend.height }, beforeAppend,
    'Appending a page should preserve the existing row position');
  assert.ok(gutenbergPages > 0);
  const importedReaderPath = '/read/' + catalogDoc.id;
  await page.getByRole('button',{name:'Add to Library',exact:true}).first().click();
  await page.waitForURL(url => url.pathname === importedReaderPath);
  await bookmarkTrigger.waitFor();
  await page.getByRole('button',{name:'Back to library',exact:true}).click();
  await page.getByRole('button',{name:'Import Books',exact:true}).click();
  await onlineLibrary.getByText('1 imported · 0 of 1 left').waitFor();
  await onlineLibrary.getByRole('timer').filter({ hasText: 'Next quota slot in' }).waitFor();
  await onlineLibrary.click();
  await onlineLibraryDialog.getByText('1 imported · 0 of 1 left').waitFor();
  await onlineLibraryDialog.getByRole('timer').filter({ hasText: 'Next quota slot in' }).waitFor();
  await page.getByRole('button',{name:'Back to catalogs',exact:true}).click();
  await page.getByRole('button',{name:'Browse Books',exact:true}).nth(0).click();
  const newImportAction = onlineLibraryDialog.getByRole('button', {name:'Add to Library',exact:true});
  await newImportAction.waitFor();
  assert.equal(await newImportAction.isDisabled(), true);
  await onlineLibraryDialog.getByRole('link', {name:'Download PDF',exact:true}).last().waitFor();
  await onlineLibraryDialog.getByRole('button',{name:'Save to Library',exact:true}).click();
  await page.waitForURL(url => url.pathname === importedReaderPath);
  await bookmarkTrigger.waitFor();
  assert.equal(imports,2);assert.equal(membershipWrites,1);assert.equal(memberships.size,seeds.length+1);assert.equal(docs.filter(d=>d.id===catalogDoc.id).length,1);
  await page.getByRole('button',{name:'Back to library',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Import Books',exact:true}).click();
  await onlineLibrary.getByText('1 imported · 0 of 1 left').waitFor();
  allowanceResponses = [
    { imported: 1, daily_limit: 1, remaining: 0, retry_after_seconds: 3 },
    { imported: 0, daily_limit: 1, remaining: 1, retry_after_seconds: null },
  ];
  await onlineLibrary.click();
  await onlineLibraryDialog.getByRole('timer').filter({ hasText: /Next quota slot in [123]s/ }).waitFor();
  assert.equal(await newImportAction.isDisabled(), true);
  await onlineLibraryDialog.getByText('0 imported · 1 of 1 left').waitFor();
  assert.equal(await newImportAction.isEnabled(), true);
  assert.equal(await onlineLibraryDialog.getByRole('timer').count(), 0);
  // Click backdrop, then upload a TXT using the actual workflow controller.
  await page.mouse.click(5,5);
  await page.getByRole('dialog', { name: 'Online library' }).waitFor({ state: 'hidden' });
  await page.setViewportSize({width:1280,height:900});
  await page.getByRole('button',{name:'Import Books',exact:true}).click();
  await page.getByRole('button',{name:/Upload a book/}).click();
  await page.locator('input[type=file]').first().setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a PDF')});
  await page.getByText(/contents do not match|valid.*PDF|Choose a PDF/).first().waitFor();
  await page.locator('input[type=file]').first().setInputFiles({name:'chapter.txt',mimeType:'text/plain',buffer:Buffer.from('Chapter One\n\nReadable upload text.')});
  await page.getByText('chapter.txt',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Remove file',exact:true}).click();
  assert.equal(await page.getByText('chapter.txt',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Refactored Profile',exact:true}).click();
  await page.getByRole('button',{name:'Log Out',exact:true}).click();
  await page.getByRole('button',{name:'Sign In',exact:true}).first().waitFor();
  // The standalone engine fixture owns a fresh context, independent of app/auth routes.
  await context.close();
  context=await browser.newContext({viewport:{width:1280,height:900}});
  page=await context.newPage();
  page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(60000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/__architecture-qa`,{waitUntil:'domcontentloaded'});
  await page.getByRole('region',{name:'QA PDF PDF reader',exact:true}).waitFor({timeout:20000});
  await page.waitForFunction(()=>document.querySelector('canvas')?.width>0);
  await page.getByRole('button',{name:'Zoom in',exact:true}).click();
  await page.waitForFunction(()=>window.qaEvents.some(p=>p.format==='pdf'&&p.page===2&&p.view.scale>1.3));
  await page.getByRole('button',{name:'Switch EPUB',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('iframe').length>0);
  await page.getByText('EPUB ready',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Larger EPUB',exact:true}).click();
  await page.frameLocator('iframe').locator('body[style*="125%"]').waitFor();
  assert.equal(await page.evaluate(()=>window.qaEvents.filter(p=>p.format==='epub').length),0);
  await page.getByRole('button',{name:'Next EPUB',exact:true}).click();
  await page.waitForFunction(()=>window.qaEvents.some(p=>p.format==='epub'&&p.cfi)).catch(async error => { console.log('EPUB diagnostics',await page.locator('body').innerText(),await page.evaluate(()=>window.qaEvents));throw error; });
  await page.goto(`http://127.0.0.1:${port}/__architecture-qa`,{waitUntil:'domcontentloaded'});
  await page.getByRole('region',{name:'QA PDF PDF reader',exact:true}).waitFor({timeout:20000});
  assert.deepEqual(errors,[]);
  console.log('PASS: auth/session, TXT, bookmark failure/success, profile/password, preferences, catalog cancellation, upload validation/reset, logout, PDF resume/zoom, EPUB navigation/disposal; no browser exceptions.');
} finally { await browser.close(); await server.close(); }

