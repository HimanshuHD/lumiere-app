import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import { launchBrowser } from './diagnostics.mjs';
import {createServer} from 'vite';
import {accessibilityPdf} from './accessibility-fixtures.mjs';
const api='http://127.0.0.1:54321',userId='81000000-0000-4000-8000-000000000001';
process.env.VITE_SUPABASE_URL=api;process.env.VITE_SUPABASE_ANON_KEY='accessibility-fixture-key';
const seeds=JSON.parse(readFileSync(new URL('../../supabase/seeds/demo.sql',import.meta.url),'utf8').split('$demo_stories$')[1]);
const docs=seeds.map(story=>({...story,origin:'demo',visibility:'shared',uploaded_by:null,file_format:'txt',file_url:null,file_storage_path:null,cover_url:null,chapter_count:story.chapters.length}));
docs[0].chapters[0].content = Array.from({ length: 4 }, () => docs[0].chapters[0].content).join('\n\n');
const fixture=`<!doctype html><html lang="en"><head><title>Accessibility fixtures</title></head><body><div id="root"></div><script type="module">
import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{Modal,ToastProvider,useToast}from'/src/shared/ui/index.ts';import{PdfViewer}from'/src/components/PdfViewer.tsx';import'/src/index.css';
function Dialogs(){const{showToast}=useToast();const[open,setOpen]=useState(false),[nested,setNested]=useState(false);return React.createElement('section',null,
React.createElement('h1',null,'Dialog tests'),React.createElement('button',{onClick:()=>setOpen(true)},'Open test dialog'),open&&React.createElement(Modal,{label:'Test dialog',onClose:()=>setOpen(false),className:'flex items-center justify-center bg-black/50'},React.createElement('div',{className:'bg-white p-8',onClick:e=>e.stopPropagation()},
React.createElement('h2',null,'Test dialog'),React.createElement('label',{htmlFor:'dialog-input'},'Dialog input'),React.createElement('input',{id:'dialog-input'}),React.createElement('button',{onClick:()=>showToast('Modal notification','error')},'Show dialog notification'),React.createElement('button',{onClick:()=>setNested(true)},'Open nested dialog'),React.createElement('button',{onClick:()=>setOpen(false)},'Close test dialog'),nested&&React.createElement(Modal,{label:'Nested dialog',onClose:()=>setNested(false),className:'flex items-center justify-center bg-black/50'},React.createElement('div',{className:'bg-white p-8',onClick:e=>e.stopPropagation()},React.createElement('h2',null,'Nested dialog'),React.createElement('button',{onClick:()=>setNested(false)},'Close nested dialog'))))));}
function Fixture(){const[mode,setMode]=useState('dialogs'),[url,setUrl]=useState('/a11y.pdf');window.renewPdf=()=>setUrl('/a11y.pdf?renewed=1');return React.createElement('main',null,React.createElement('button',{onClick:()=>setMode(mode==='pdf'?'dialogs':'pdf')},'Switch fixture'),mode==='pdf'?React.createElement(PdfViewer,{url,title:'Accessible PDF'}):React.createElement(Dialogs));}createRoot(document.getElementById('root')).render(React.createElement(ToastProvider,null,React.createElement(Fixture)));
</script></body></html>`;
const server=await createServer({server:{host:'127.0.0.1',port:0},plugins:[{name:'accessibility-fixtures',configureServer(s){s.middlewares.use(async(req,res,next)=>{
 if(req.url.startsWith('/a11y.pdf')){res.setHeader('Content-Type','application/pdf');res.end(accessibilityPdf());return;}
 if(req.url!=='/__a11y')return next();res.setHeader('Content-Type','text/html');res.end(await s.transformIndexHtml(req.url,fixture));
});}}]});await server.listen();
const browser=await launchBrowser({...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage',...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?['--single-process','--no-zygote']:[])]});
const errors=[],audits=[];const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
let page;
try{
 const context=await browser.newContext({viewport:{width:1280,height:900},hasTouch:true});
 await context.addInitScript(({userId})=>{if(window!==window.top || location.protocol==='about:')return;if(!sessionStorage.getItem('a11y-initialized')){localStorage.setItem('sb-127-auth-token',JSON.stringify({access_token:'fixture-token',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:{id:userId,email:'qa@example.test',user_metadata:{},app_metadata:{}}}));sessionStorage.setItem('a11y-initialized','yes');}},{userId});
 await context.route(`${api}/**`,async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname,body=req.postDataJSON();let data=[];
  if(path.endsWith('/logout'))return route.fulfill({status:204});
  if(path.endsWith('/profiles'))data={full_name:'Accessibility QA',avatar_url:null};
  else if(path.endsWith('/document_library_memberships'))data=docs.map(doc=>({document_id:doc.id}));
  else if(path.endsWith('/documents')){const id=url.searchParams.get('id')?.replace('eq.','');data=url.searchParams.get('select')==='*'?docs.filter(d=>d.id===id):docs.map(({chapters,...d})=>d);}
  else if(path.endsWith('/functions/v1/opds-fetch'))data={title:'Test catalog',books:[],count:0};
  else if(path.endsWith('/rpc/save_reading_position'))data={accepted:true,row:{id:'position',user_id:userId,document_id:body.p_document_id,position:body.p_position,chapter_index:body.p_chapter_index,scroll_percent:body.p_scroll_percent,revision:1,mutation_id:body.p_mutation_id,updated_at:'2026-11-04'}};
  await route.fulfill({json:data});
 });
 page=await context.newPage();page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(60000);page.on('pageerror',e=>errors.push(e.message));
 const axePath=createRequire(import.meta.url).resolve('axe-core/axe.min.js');
 async function scan(name,scope){await page.locator('#root[inert]').waitFor({state:'detached'});await page.addScriptTag({path:axePath});const result=await page.evaluate(async scope=>{const result=await window.axe.run(scope ? document.querySelector(scope) : document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}});return result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({html:n.html,summary:n.failureSummary}))}));},scope);audits.push({name,violations:result});console.log('AXE',name,JSON.stringify(result));}
 async function go(path){await page.goto(origin+path,{waitUntil:'domcontentloaded'});await page.locator('#root[inert]').waitFor({state:'detached'});}
 await go('/');await page.getByRole('button',{name:'Accessibility QA',exact:true}).waitFor();await scan('library');
 const open=page.getByRole('button',{name:`Open ${docs[0].title}`,exact:true}).last();await open.focus();await page.keyboard.press('Enter');
 await page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();await scan('reader-light');
 const bookmarkToggle=page.getByRole('button',{name:'Bookmarks',exact:true});
 await bookmarkToggle.focus();await page.keyboard.press('Enter');
 await page.getByRole('complementary',{name:'Bookmarks',exact:true}).waitFor();
 await scan('reader-bookmarks');
 await page.keyboard.press('Escape');
 assert.equal(await bookmarkToggle.evaluate(button=>button===document.activeElement),true);
 await page.getByRole('button',{name:'Reader settings',exact:true}).focus();await page.keyboard.press('Enter');
 const readerSettings = page.getByRole('dialog',{name:'Reader settings',exact:true});
 await readerSettings.waitFor();
 assert.equal(await readerSettings.getAttribute('aria-modal'), null);
 assert.equal(await page.getByRole('button',{name:'Reader settings',exact:true}).getAttribute('aria-expanded'), 'true');
 await scan('reader-settings');
 await readerSettings.getByRole('button',{name:'Spacious',exact:true}).click();
 assert.equal(await readerSettings.getByRole('button',{name:'Spacious',exact:true}).getAttribute('aria-pressed'), 'true');
 await readerSettings.getByRole('button',{name:'Reset reader settings',exact:true}).click();
 assert.equal(await readerSettings.getByRole('button',{name:'Comfortable (default)',exact:true}).getAttribute('aria-pressed'), 'true');
 // The settings panel does not intercept pointer actions outside it.
 await page.getByRole('region',{name:'Reading area',exact:true}).click({position:{x:20,y:150}});
 await readerSettings.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Switch to dark reader theme',exact:true}).click();
 await page.waitForFunction(()=>document.documentElement.dataset.appTheme==='dark');
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('main > div')).backgroundColor==='rgb(28, 25, 23)');
 await page.getByRole('button',{name:'Reader settings',exact:true}).click();
 await page.getByRole('button',{name:'Small',exact:true}).hover();
 await scan('reader-settings-dark-hover');
 await page.keyboard.press('Escape');
 await scan('reader-dark');
 await page.getByRole('button',{name:'Switch to light reader theme',exact:true}).click();
 await page.waitForFunction(()=>document.documentElement.dataset.appTheme==='light');
 await page.getByRole('button',{name:'Open contents',exact:true}).click();await page.getByRole('complementary',{name:'Contents',exact:true}).waitFor();await scan('contents');await page.keyboard.press('Escape');
 assert.equal(await page.getByRole('button',{name:'Open contents',exact:true}).evaluate(e=>e===document.activeElement),true);
 const focusMode = page.getByRole('button', { name: 'Enter fullscreen', exact: true });
 const leaveFocus = page.getByRole('button', { name: 'Exit fullscreen', exact: true });
 const contents = page.getByRole('button', { name: 'Open contents', exact: true });
 const anchor = await page.evaluate(() => {
   const paragraphs = document.querySelectorAll('[data-reading-paragraph]');
   return { index: Math.floor(paragraphs.length / 2), fraction: 0.3 };
 });
 const atReadingAnchor = ({ index, fraction }) => {
   const scrollport = document.querySelector('.reader-scrollport');
   const paragraph = scrollport.querySelectorAll('[data-reading-paragraph]')[index].getBoundingClientRect();
   const offset = scrollport.getBoundingClientRect().top - paragraph.top;
   return Math.abs(offset - paragraph.height * fraction) <= 2;
 };
 const header = page.getByRole('banner');
 const readingArea = page.getByRole('region', { name: 'Reading area' });
 const closedWidth = await readingArea.evaluate(element => element.clientWidth);
 const { y: headerTop, height: headerHeight } = await header.boundingBox();
 assert.equal(headerHeight, 56);
 const sidebar = page.getByRole('complementary', { name: 'Contents', exact: true });
 assert.equal(await header.count(), 1);
 assert.equal(await header.getByRole('button', { name: 'Library', exact: true }).count(), 0);
 await readingArea.evaluate((element, { index, fraction }) => {
   const paragraph = element.querySelectorAll('[data-reading-paragraph]')[index].getBoundingClientRect();
   const offset = paragraph.top - element.getBoundingClientRect().top;
   element.scrollTo({ top: element.scrollTop + offset + paragraph.height * fraction, behavior: 'instant' });
 }, anchor);
 await page.waitForFunction(() => {
   const progress = document.querySelector('[role="progressbar"][aria-label="Reading progress"]');
   return Number(progress?.getAttribute('aria-valuenow')) > 0;
 });
 await page.waitForFunction(atReadingAnchor, anchor);
 await contents.click();
 await sidebar.waitFor();
 await page.waitForFunction(atReadingAnchor, anchor);
 assert(await readingArea.evaluate(element => element.clientWidth) < closedWidth);
 assert.equal(await header.evaluate(element => element.getBoundingClientRect().top), headerTop);
 assert(await page.evaluate(() => window.scrollY === 0 && document.documentElement.scrollHeight <= innerHeight));
 await page.keyboard.press('Escape');
 await contents.waitFor();
 await page.waitForFunction(atReadingAnchor, anchor);
 assert.equal(await readingArea.evaluate(element => element.clientWidth), closedWidth);
 await focusMode.focus();
 await page.keyboard.press('Enter');
 await leaveFocus.waitFor();
 assert.equal(await header.isVisible(), true);
 assert.equal(await header.getByRole('button', { name: 'Book actions' }).count(), 0);
 await page.waitForFunction(atReadingAnchor, anchor);
 await leaveFocus.click();
 await focusMode.waitFor();
 assert(await focusMode.evaluate(element => element === document.activeElement));
 await page.waitForFunction(atReadingAnchor, anchor);
 await page.setViewportSize({ width: 320, height: 640 });
 // Chromium can report the new viewport before the reader's resize observer restores its scroll.
 await page.waitForFunction(atReadingAnchor, anchor);
 assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
 assert(await header.locator('.brand-logo').isVisible());
 assert.equal((await header.boundingBox()).height, 56);
 await scan('reader-narrow');
 await contents.tap();
 await sidebar.waitFor();
 await page.getByRole('button', { name: 'Close contents', exact: true }).tap();
 await page.setViewportSize({ width: 1280, height: 900 });
 await page.getByRole('button',{name:'Back to library',exact:true}).first().click();
 await page.locator('#root[inert]').waitFor({state:'detached'});
 const importer=page.getByRole('button',{name:'Import Books',exact:true});await importer.focus();await page.keyboard.press('Enter');assert.equal(await importer.getAttribute('aria-expanded'),'true');
 await page.keyboard.press('Tab');await page.keyboard.press('Tab');await page.keyboard.press('Enter');
 await page.getByRole('dialog',{name:'Online library',exact:true}).waitFor();await scan('online-library');
 for(let i=0;i<12;i++){await page.keyboard.press('Tab');assert(await page.evaluate(()=>!!document.activeElement.closest('dialog[open]')));}
 await page.keyboard.press('Escape');assert(await importer.evaluate(e=>e===document.activeElement));
 await go('/profile');await page.getByLabel('Full Name',{exact:true}).waitFor();await scan('profile');
 const appTheme = page.getByRole('combobox', { name: 'App theme' });
 const waitForAppTheme = theme => page.waitForFunction(value => document.documentElement.dataset.appTheme === value, theme);
 await appTheme.focus();
 await appTheme.selectOption('dark');
 await waitForAppTheme('dark');
 assert(await appTheme.evaluate(control => control === document.activeElement));
 await page.emulateMedia({ colorScheme: 'light' });
 await page.reload({ waitUntil: 'domcontentloaded' });
 await appTheme.waitFor();
 assert.equal(await appTheme.inputValue(), 'dark');
 await waitForAppTheme('dark');
 await appTheme.selectOption('system');
 await waitForAppTheme('light');
 await page.emulateMedia({ colorScheme: 'dark' });
 await waitForAppTheme('dark');
 await page.setViewportSize({ width: 375, height: 800 });
 await go('/');
 await page.getByRole('heading', { name: 'My Library', exact: true }).waitFor();
 await page.locator('.library-book-copy').first().waitFor();
 await waitForAppTheme('dark');
 await scan('library-mobile-system-dark');
 const librarySearch = page.getByRole('searchbox', { name: 'Search library' });
 await librarySearch.fill('No matching title QA');
 await page.getByRole('status').getByText('No documents found matching your search.').waitFor();
 await page.setViewportSize({ width: 320, height: 800 });
 const mobileNav = page.getByRole('navigation', { name: 'Main navigation' });
 assert.equal((await mobileNav.boundingBox()).height, 56);
 const navigationMenu = mobileNav.getByRole('button', { name: 'Navigation menu', exact: true });
 await navigationMenu.focus();
 await page.keyboard.press('Enter');
 await mobileNav.getByRole('button', { name: 'Bookmarks', exact: true }).waitFor();
 assert.equal((await mobileNav.boundingBox()).height, 56);
 await scan('mobile-navigation', '.app-header');
 await page.keyboard.press('Escape');
 assert(await navigationMenu.evaluate(button => button === document.activeElement));
 assert.equal(await navigationMenu.getAttribute('aria-expanded'), 'false');
 await navigationMenu.tap();
 await mobileNav.getByRole('button', { name: 'Bookmarks', exact: true }).tap();
 await page.waitForURL('**/bookmarks');
 await page.getByRole('heading', { name: 'Bookmarks', exact: true }).waitFor();
 await page.locator('[data-page-outgoing]').waitFor({ state: 'detached' });
 await navigationMenu.tap();
 await mobileNav.getByRole('button', { name: 'Library', exact: true }).tap();
 await page.getByRole('heading', { name: 'My Library', exact: true }).waitFor();
 assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
 await page.setViewportSize({ width: 1280, height: 900 });
 await page.emulateMedia({ colorScheme: 'light' });
 await waitForAppTheme('light');
 await go('/upload');await page.getByLabel('Book Name',{exact:false}).waitFor();await scan('upload');
 const chooser=page.waitForEvent('filechooser');await page.getByRole('button',{name:'Choose document file',exact:true}).focus();await page.keyboard.press('Enter');await(await chooser).setFiles({name:'bad.pdf',mimeType:'application/pdf',buffer:Buffer.from('bad')});await page.locator('#upload-error').waitFor();await scan('upload-error');
 await go('/');await page.getByRole('button',{name:'Accessibility QA',exact:true}).click();await page.keyboard.press('Escape');assert.equal(await page.getByRole('button',{name:'Accessibility QA',exact:true}).getAttribute('aria-expanded'),'false');
 await page.getByRole('button',{name:'Accessibility QA',exact:true}).click();await page.getByRole('button',{name:'Log Out',exact:true}).click();await page.getByLabel('Email',{exact:true}).waitFor();await scan('sign-in');
 await page.getByLabel('Email',{exact:true}).fill('bad@example.test');await page.getByLabel('Password',{exact:true}).fill('wrong-password');
 // Native dialogs: Tab containment, Escape, nested ownership and focus restoration.
 await go('/__a11y');const trigger=page.getByRole('button',{name:'Open test dialog',exact:true});await trigger.focus();await page.keyboard.press('Enter');await page.getByRole('dialog',{name:'Test dialog',exact:true}).waitFor();
 await page.getByRole('button',{name:'Show dialog notification',exact:true}).click();await page.getByRole('dialog',{name:'Test dialog',exact:true}).getByText('Modal notification',{exact:true}).waitFor();await scan('shared-dialog');await page.getByRole('button',{name:'Dismiss notification',exact:true}).click();for(let i=0;i<8;i++){await page.keyboard.press(i%2?'Shift+Tab':'Tab');assert(await page.evaluate(()=>!!document.activeElement.closest('dialog[open]')));}
 await page.getByRole('button',{name:'Open nested dialog',exact:true}).click();await page.keyboard.press('Escape');assert(await page.getByRole('button',{name:'Open nested dialog',exact:true}).evaluate(e=>e===document.activeElement));await page.keyboard.press('Escape');assert(await trigger.evaluate(e=>e===document.activeElement));assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
 await page.getByRole('button',{name:'Switch fixture',exact:true}).click();
 await page.getByRole('button', { name: 'Continuous scroll', exact: true }).click();
 async function ready(){await page.waitForFunction(()=>document.querySelector('[aria-label="Accessible PDF PDF reader"]')?.getAttribute('aria-busy')==='false'&&!!document.querySelector('.textLayer'));}
 await ready();await page.getByText('Accessible PDF text',{exact:true}).waitFor({state:'attached'});await scan('pdf');
 assert.equal(await page.locator('.annotationLayer a').count(),2);
 assert.equal(await page.locator('.annotationLayer a[href^="javascript:"]').count(),0);
 const external=page.getByRole('link',{name:/Open external link:/});assert.equal(await external.getAttribute('target'),'_blank');assert.equal(await external.getAttribute('rel'),'noopener noreferrer');
 const selected=await page.evaluate(()=>{const text=document.querySelector('.textLayer');const selection=window.getSelection();selection.selectAllChildren(text);return selection.toString();});assert(selected.includes('Accessible PDF text'));
 async function aligned(){const sizes=await page.evaluate(()=>{const c=document.querySelector('canvas').getBoundingClientRect(),t=document.querySelector('.textLayer').getBoundingClientRect(),a=document.querySelector('.annotationLayer').getBoundingClientRect();return[c,t,a].map(r=>({x:r.x,y:r.y,w:r.width,h:r.height}));});for(const r of sizes.slice(1)){assert(Math.abs(r.w-sizes[0].w)<1 && Math.abs(r.h-sizes[0].h)<1 && Math.abs(r.x-sizes[0].x)<1 && Math.abs(r.y-sizes[0].y)<1, JSON.stringify(sizes));}}
 await aligned();if(process.env.A11Y_SCREENSHOTS)await page.screenshot({path:process.env.A11Y_SCREENSHOTS+'/pdf-wide.png'});for(let i=0;i<4;i++)await page.getByRole('button',{name:'Zoom in',exact:true}).click();await ready();await aligned();assert.equal(await page.locator('.annotationLayer a').count(),2);
 await page.setViewportSize({width:600,height:800});await page.getByRole('button',{name:'Fit width',exact:true}).click();await ready();await aligned();if(process.env.A11Y_SCREENSHOTS)await page.screenshot({path:process.env.A11Y_SCREENSHOTS+'/pdf-mobile.png'});
 await page.getByRole('link',{name:'Go to linked location in this PDF',exact:true}).focus();await page.keyboard.press('Enter');await page.getByText('Landscape second page',{exact:true}).waitFor({state:'attached'});await ready();await aligned();
 await page.getByRole('button',{name:'Next PDF page',exact:true}).click();await page.getByText(/This page has no extractable text/).waitFor();assert.equal(await page.locator('.annotationLayer a').count(),0);
 await page.getByRole('button',{name:'Previous PDF page',exact:true}).click();await ready();await page.evaluate(()=>window.renewPdf());await ready();await page.getByText('Landscape second page',{exact:true}).waitFor({state:'attached'});
 const pdfReadingArea = page.getByRole('region', { name: 'PDF reading area' });
 await pdfReadingArea.focus();
 for (const key of ['Home', 'PageDown', 'End', 'Home']) await pdfReadingArea.press(key);
 await page.getByText('Accessible PDF text', { exact: true }).waitFor({ state: 'attached' });
 await ready();
 await aligned();
 assert.equal(await page.getByText('Landscape second page', { exact: true }).count(), 0);
 assert.equal(await page.locator('.annotationLayer a').count(), 2);
 await page.getByRole('link', { name: 'Go to linked location in this PDF', exact: true }).focus();
 await page.keyboard.press('End');
 assert.equal(await page.getByRole('textbox', { name: 'Current PDF page' }).inputValue(), '1');
 await page.getByRole('button',{name:'Switch fixture',exact:true}).click();assert.equal(await page.locator('.textLayer,.annotationLayer').count(),0);
 await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await page.evaluate(()=>{const indicator=document.createElement('span');indicator.className='animate-spin';document.body.append(indicator);const count=getComputedStyle(indicator).animationIterationCount;indicator.remove();return count;}),'1');
 console.log('PASS: keyboard document opening, disclosures, native/nested dialog focus, file picker, PDF text/links/zoom/resize/renewal/cleanup.');
 assert.deepEqual(errors,[]);assert.deepEqual(audits.filter(a=>a.violations.length),[]);console.log('PASS: representative WCAG axe checks; no browser exceptions.');
}catch(error){if(page)console.error('A11y fixture failure',page.url(),await page.locator('h1,h2,[role=alert]').allTextContents().catch(()=>[]));throw error;}
finally{await browser.close();await server.close();}

