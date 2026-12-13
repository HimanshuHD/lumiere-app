// Actual application, synthetic accounts and mocked Supabase. No external account is accessed.
import assert from 'node:assert/strict';
import { launchBrowser } from './diagnostics.mjs';
import { epub, fixedLayoutEpub, longMixedPdf, outlinedPdf, pdf } from './fixtures.mjs';
import { createServer, build, preview } from 'vite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const api='http://127.0.0.1:54321';
process.env.VITE_SUPABASE_URL=api; process.env.VITE_SUPABASE_ANON_KEY='navigation-test-key';
const a='81000000-0000-4000-8000-000000000001', b='81000000-0000-4000-8000-000000000002';
const id='82000000-0000-4000-8000-000000000001', hidden='82000000-0000-4000-8000-000000000002', denied='82000000-0000-4000-8000-000000000003';
const pdfId='82000000-0000-4000-8000-000000000004', epubId='82000000-0000-4000-8000-000000000005';
const outlinedId='82000000-0000-4000-8000-000000000006';
const fixedEpubId='82000000-0000-4000-8000-000000000008';
const longPdfId='82000000-0000-4000-8000-000000000007';
const user=account=>({id:account,email:account===a?'a@example.test':'b@example.test',user_metadata:{},app_metadata:{},aud:'authenticated',role:'authenticated'});
const session=account=>({access_token:account===a?'token-a':'token-b',refresh_token:'test-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:user(account)});
const doc={id,title:'Navigation story',author:'QA',category:'Fiction',summary:'QA',reading_time:1,cover_url:null,chapters:[{title:'First chapter',content:'A paragraph for the navigation regression. '.repeat(30)}],chapter_count:1,is_featured:false,created_at:'2026-11-04',origin:'demo',visibility:'shared',uploaded_by:null,file_format:'txt'};
const workspaceUsers = Array.from({length: 26}, (_, index) => ({
  user_id: '83000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
  display_name: index === 0 ? 'Workspace administrator' : 'Registered user ' + (index + 1),
  email: 'account-' + (index + 1) + '@example.test',
  created_at: '2026-12-01T10:00:00Z',
  catalog_role: index === 0 ? 'admin' : index === 25 ? 'catalog_moderator' : 'user',
  can_manage_moderator_access: index !== 0,
  moderator_revision: index === 25 ? 1 : 0,
}));
const launch=()=>launchBrowser({...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage',...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?['--single-process','--no-zygote']:[])]});
let browser=await launch();
async function freshBrowser(){await browser.close();browser=await launch();}
const errors=[];
async function pageFor(server,base,account=a) {
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  await context.addInitScript(({initial})=>{
    if(window!==window.top || location.protocol==='about:')return;
    if(!sessionStorage.getItem('qa-initialized')){
      if(initial)localStorage.setItem('sb-127-auth-token',JSON.stringify(initial));
      sessionStorage.setItem('qa-initialized','yes');
    }
  },{initial:account?session(account):null});
  const state={account,catalogRole:"user",catalogRoleResponse:null,fail:false,hold:false,requests:[],pending:[],saved:[]};
  const accounts = workspaceUsers.map(account => ({ ...account }));
  const events = [{
    operation_id:id,actor_id:a,target_id:accounts[25].user_id,revision:1,previously_enabled:false,enabled:true,
    reason:'Catalog training complete',changed_at:'2026-12-02T12:00:00Z',
  }];
  state.accessRequests = [];
  state.reviewSubmissions = [];
  const adminRequests = [];
  state.addReviewRequest = (index, reason) => {
    const request = {
      request_id:crypto.randomUUID(), applicant_id:accounts[index].user_id, status:'pending',
      reason, created_at:new Date().toISOString(), resolved_at:null, reviewer_id:null,
      decision_reason:null, internal_note:null,
    };
    adminRequests.push(request);
    return request;
  };
  state.addReviewRequest(2, 'Ready to help inspect catalog changes.');
  for (let index = 0; index < 25; index++) {
    const older = state.addReviewRequest(2, 'Archived application ' + index);
    older.status = 'cancelled';
    older.resolved_at = new Date(Date.UTC(2026, 10, 1, index)).toISOString();
  }
  const featuredBooks = [
    { ...doc, id, title:'Published fixture' },
    { ...doc, id:denied, title:null, author:null },
    { ...doc, id:pdfId, title:'A long featured book title that wraps with the cover and aligned buttons' },
    { ...doc, id:epubId, title:'Third eligible fixture' },
    { ...doc, id:outlinedId, title:'Fourth eligible fixture' },
    { ...doc, id:hidden, title:'Replacement fixture' },
  ];
  state.featuredIds = featuredBooks.slice(0, 5).map(book => book.id);
  state.featuredPublishes = [];
  state.categoryAdminReads = 0;
  const importBase = { paused: false, account_daily_imports: 10, account_concurrency: 1, global_concurrency: 3,
    account_attempts: 20, global_attempts: 120, account_daily_bytes: 335544320,
    global_daily_bytes: 2147483648, additional_storage_bytes: 1073741824 };
  state.importPolicy = { revision: 0, base: importBase, effective: importBase, override: null, audit: [] };
  state.bookCategoryWrites = [];
  const categoryRows = [
    {id, label:'Science', slug:'science', sort_order:20, active:true},
    {id:hidden, label:'Others', slug:'others', sort_order:100, active:true},
  ];
  const categoryRequests = [
    {id, requester:b, label:'Reader category fixture', reason:'A suggestion', status:'pending', decision_note:null},
    {id:hidden, requester:b, label:'Existing decision', reason:null, status:'approved', decision_note:'Already approved'},
  ];
  state.profileSubmissions = [];
  state.profileModeratorHistory = new Map([[a, []], [b, []]]);
  const progressByDocument = new Map();
  state.bookmarks = [];
  await context.route(`${api}/**`,async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,body=req.postDataJSON();let data=[];
    const requestAccount=req.headers().authorization==='Bearer token-b'?b:a;
    if(path.endsWith('/logout')){state.account=null;return route.fulfill({status:204});}
    if(path.endsWith('/token')){state.account=body.email==='b@example.test'?b:a;return route.fulfill({json:session(state.account)});}
    if(path.endsWith('/user'))data=user(requestAccount);
    else if(path.endsWith('/rpc/current_catalog_role')){
      if(state.catalogRoleResponse) await state.catalogRoleResponse;
      data=state.catalogRole;
    }
    else if(path.endsWith('/rpc/get_admin_catalog_import_policy')){
      data = { ...state.importPolicy, as_of: new Date().toISOString() };
    }
    else if(path.endsWith('/rpc/change_admin_catalog_import_policy')){
      const previous = state.importPolicy;
      if (body.p_revision !== previous.revision) return route.fulfill({ status: 409, json: { code: 'PT409', message: 'The policy changed. Refresh it before saving.' } });
      const base = { ...previous.base, ...body.p_limits, paused: body.p_action === 'pause' };
      const { audit, ...before } = previous;
      const next = { ...before, revision: previous.revision + 1, base, effective: base };
      state.importPolicy = { ...next, audit: [{ revision: next.revision, actor: a, changed_at: new Date().toISOString(),
        action: body.p_action, reason: body.p_reason, before_policy: before, after_policy: next }, ...audit] };
      data = next.revision;
    }
    else if(path.endsWith('/rpc/get_moderator_request_availability')){
      if(state.profileRequestReadFailed) return route.fulfill({status:503,json:{message:'Temporary outage'}});
      const pending = state.profileModeratorHistory.get(requestAccount).find(request => request.status === 'pending');
      const nextEligibleAt = requestAccount === a ? state.profileCooldown ?? null : null;
      const availability = state.catalogRole !== 'user' ? 'ineligible'
        : pending ? 'pending' : nextEligibleAt ? 'cooldown' : 'eligible';
      data = [{availability, next_eligible_at:nextEligibleAt, pending_request_id:pending?.request_id ?? null}];
    }
    else if(path.endsWith('/rpc/list_my_moderator_requests')){
      const requests = state.profileModeratorHistory.get(requestAccount);
      const start = body.p_before_id ? requests.findIndex(request => request.request_id === body.p_before_id) + 1 : 0;
      data = requests.slice(start, start + body.p_limit).map(({submissionId: _submissionId, ...request}) => request);
    }
    else if(path.endsWith('/rpc/submit_moderator_request')){
      state.profileSubmissions.push(body);
      const requests = state.profileModeratorHistory.get(requestAccount);
      let request = requests.find(item => item.submissionId === body.p_submission_id);
      if (!request) {
        request = {
          request_id:crypto.randomUUID(), submissionId:body.p_submission_id, status:'pending',
          reason:body.p_reason, created_at:new Date().toISOString(), resolved_at:null, rejection_reason:null,
        };
        requests.unshift(request);
      }
      if (state.dropProfileSubmissionResponse) {
        state.dropProfileSubmissionResponse = false;
        return route.fulfill({status:503,json:{message:'Temporary outage'}});
      }
      data = [{request_id:request.request_id,request_status:request.status}];
    }
    else if(path.endsWith('/rpc/cancel_moderator_request')){
      const request = state.profileModeratorHistory.get(requestAccount).find(item => item.request_id === body.p_request_id);
      if (!request) return route.fulfill({status:404,json:{code:'P0002'}});
      if (request.status === 'pending') {
        request.status = 'cancelled';
        request.resolved_at = new Date().toISOString();
      }
      data = request.status;
    }
    else if(path.endsWith('/rpc/list_discover_featured_pick_options')){
      const search = (body.p_search ?? '').toLowerCase();
      const option = book => ({ ...book, eligible: Boolean(book.title) });
      data = [
        ...state.featuredIds.map((pickId, index) => ({ ...option(featuredBooks.find(book => book.id === pickId)), pick_position:index + 1 })),
        ...featuredBooks.filter(book => !state.featuredIds.includes(book.id) && book.title
          && [book.title, book.author].some(value => value?.toLowerCase().includes(search)))
          .map(book => ({ ...option(book), pick_position:null })),
      ];
    }
    else if(path.endsWith('/rpc/set_discover_featured_picks')){
      state.featuredPublishes.push(body);
      if(state.featuredPublishFailed) return route.fulfill({status:503,json:{message:'Featured publishing temporarily unavailable.'}});
      if(JSON.stringify(body.p_expected_ids)!==JSON.stringify(state.featuredIds)) {
        return route.fulfill({status:409,json:{code:'40001',message:'Featured picks changed. Reload before saving.'}});
      }
      state.featuredIds=body.p_document_ids;
      return route.fulfill({status:204});
    }
    else if(path.endsWith('/rpc/list_discover_featured_picks')){
      data=state.featuredIds.map(pickId => featuredBooks.find(book => book.id === pickId)).filter(book => book.title);
    }
    else if(path.endsWith('/rpc/list_book_categories')){
      if (body.p_include_inactive) {
        state.categoryAdminReads++;
        if (state.categoriesUnavailable) return route.fulfill({status:503,json:{message:'Category service unavailable'}});
        if (!state.categoriesEmpty) data = categoryRows;
      } else data = categoryRows.filter(row => row.active);
    }
    else if(path.endsWith('/rpc/manage_book_category')){
      state.bookCategoryWrites.push(body);
      const row = categoryRows.find(category => category.id === body.p_id);
      Object.assign(row, {label:body.p_label, sort_order:body.p_sort_order, active:body.p_active});
      data = row.id;
    }
    else if(path.endsWith('/rpc/list_book_category_requests')){
      data = body.p_admin ? categoryRequests : categoryRequests.filter(row => row.requester === requestAccount);
    }
    else if(path.endsWith('/rpc/request_book_category')){
      if (state.categorySubmissionUnavailable) return route.fulfill({status:503,json:{message:'Category submission unavailable'}});
      data = crypto.randomUUID();
      categoryRequests.push({id:data, requester:requestAccount, label:body.p_label, reason:body.p_reason, status:'pending', decision_note:null});
    }
    else if(path.endsWith('/rpc/review_book_category_request')){
      if (state.categoryReviewUnavailable) return route.fulfill({status:503,json:{message:'Category review unavailable'}});
      const row = categoryRequests.find(request => request.id === body.p_id);
      Object.assign(row, {status:body.p_approve ? 'approved' : 'rejected', decision_note:body.p_note});
      if (body.p_approve) categoryRows.push({id:row.id, label:row.label, slug:'graphic-novels', sort_order:100, active:true});
      return route.fulfill({status:204});
    }
    else if(path.endsWith('/rpc/get_admin_workspace_summary')){
      if (state.adminSummaryHold) await state.adminSummaryHold;
      if(state.workspaceUnavailable) return route.fulfill({status:503,json:{message:'Temporary outage'}});
      data=[{registered_users:26,catalog_moderators:1,canonical_catalog_documents:12,unlisted_editions:0,blocked_editions:2}];
    }
    else if(path.endsWith('/functions/v1/admin-catalog-maintenance')) data={pending:0};
    else if(path.endsWith('/rpc/count_pending_moderator_requests')){
      if(state.pendingCountUnavailable) return route.fulfill({status:503,json:{message:'Count unavailable'}});
      data=adminRequests.filter(request => request.status === 'pending').length;
    }
    else if(path.endsWith('/rpc/list_admin_moderator_requests')){
      const matches = adminRequests.filter(request => body.p_request_id
        ? request.request_id === body.p_request_id
        : body.p_status === 'history' ? request.status !== 'pending' : request.status === body.p_status);
      const sorted = matches.sort((left, right) => body.p_status === 'pending'
        ? left.created_at.localeCompare(right.created_at)
        : right.resolved_at.localeCompare(left.resolved_at));
      const start = body.p_cursor_id ? sorted.findIndex(request => request.request_id === body.p_cursor_id) + 1 : 0;
      data=sorted.slice(start, start + body.p_limit).map(request => {
        const account = accounts.find(entry => entry.user_id === request.applicant_id);
        return {
          ...request, display_name:account.display_name, email:account.email, catalog_role:account.catalog_role,
          moderator_revision:account.moderator_revision, can_approve:account.catalog_role === 'user',
          cursor_at:request.resolved_at ?? request.created_at,
        };
      });
    }
    else if(path.endsWith('/rpc/review_moderator_request')){
      state.reviewSubmissions.push(body);
      const request = adminRequests.find(item => item.request_id === body.p_request_id);
      if (!request) return route.fulfill({status:404,json:{code:'P0002'}});
      const account = accounts.find(entry => entry.user_id === request.applicant_id);
      if (state.staleRequestReview) {
        state.staleRequestReview = false;
        account.moderator_revision += 1;
        return route.fulfill({status:409,json:{code:'40001'}});
      }
      const applied = request.status === 'pending';
      if (applied) {
        request.status = body.p_decision;
        request.resolved_at = new Date().toISOString();
        request.reviewer_id = a;
        request.decision_reason = body.p_reason;
        request.internal_note = body.p_internal_note ?? null;
        if (body.p_decision === 'approved') {
          account.catalog_role = 'catalog_moderator';
          account.moderator_revision += 1;
        }
      }
      data=[{request_id:request.request_id,request_status:request.status,decision_applied:applied}];
    }
    else if(path.endsWith('/rpc/list_admin_workspace_users')){
      data=accounts.filter(account =>
        (!body.p_after_user_id || account.user_id > body.p_after_user_id)
        && (!body.p_role || account.catalog_role === body.p_role)
        && (!body.p_search || account.email.toLowerCase().includes(body.p_search.toLowerCase()))
      ).slice(0, body.p_limit).map(account => ({
        ...account, pending_moderator_request_id:adminRequests.find(request =>
          request.applicant_id === account.user_id && request.status === 'pending')?.request_id ?? null,
      }));
    }
    else if(path.endsWith('/rpc/list_admin_moderator_access_history')){
      data=events.filter(event => event.target_id === body.p_target
        && (!body.p_before_revision || event.revision < body.p_before_revision)).slice(0, body.p_limit);
    }
    else if(path.endsWith('/rpc/set_catalog_moderator_access')){
      state.accessRequests.push(body);
      if (state.holdAccess) await state.holdAccess;
      if (state.failAccess) return route.fulfill({status:503,json:{message:'Temporary outage'}});
      const target = accounts.find(account => account.user_id === body.p_target);
      if (!target || state.catalogRole !== 'admin' || !target.can_manage_moderator_access) {
        return route.fulfill({status:403,json:{code:'42501'}});
      }
      const pending = adminRequests.find(request => request.applicant_id === target.user_id && request.status === 'pending');
      if (body.p_enabled && pending) return route.fulfill({status:409,json:{code:'PT409',details:pending.request_id}});
      if (state.staleAccess || target.moderator_revision !== body.p_expected_revision) {
        return route.fulfill({status:409,json:{code:'40001'}});
      }
      const previouslyEnabled = target.catalog_role === 'catalog_moderator';
      target.catalog_role = body.p_enabled ? 'catalog_moderator' : 'user';
      target.moderator_revision += 1;
      events.unshift({
        operation_id:crypto.randomUUID(),actor_id:a,target_id:target.user_id,revision:target.moderator_revision,
        previously_enabled:previouslyEnabled,enabled:body.p_enabled,reason:body.p_reason,changed_at:new Date().toISOString(),
      });
      data = target.moderator_revision;
    }
    else if(path.endsWith('/rpc/get_catalog_document_deletion_impact'))
      data=[{title:'Catalog fixture',bookmark_users:2,reading_users:1,reading_list_users:0}];
    else if(path.endsWith('/profiles'))data={full_name:state.account===b?'Account B':'Account A',avatar_url:null};
    else if(path.endsWith('/document_library_memberships'))data=[{document_id:id}];
    else if(path.endsWith('/document_reading_statuses'))data=[{document_id:id,status:'reading'}];
    else if(path.endsWith('/reader-outlined.pdf'))return route.fulfill({contentType:'application/pdf',body:outlinedPdf});
    else if(path.endsWith('/reader-long.pdf'))return route.fulfill({contentType:'application/pdf',body:longMixedPdf});
    else if(path.endsWith('/reader-fixture.pdf'))return route.fulfill({contentType:'application/pdf',body:pdf});
    else if(path.endsWith('/reader-fixed.epub'))return route.fulfill({contentType:'application/epub+zip',body:fixedLayoutEpub});
    else if(path.endsWith('/reader-fixture.epub'))return route.fulfill({contentType:'application/epub+zip',body:epub});
    else if(path.endsWith('/documents')){
      const target=url.searchParams.get('id')?.replace('eq.','');
      if(url.searchParams.get('select')==='*'){
        state.requests.push({target,account:requestAccount});
        if(state.hold){state.pending.push({route,target});return;}
        if(state.fail)return route.fulfill({status:503,json:{message:'Temporary outage'}});
        if(target===denied)return route.fulfill({status:403,json:{code:'42501',message:'Private detail must not be displayed'}});
        if (target === pdfId || target === epubId || target === outlinedId || target === longPdfId || target === fixedEpubId) {
          const format = target === epubId || target === fixedEpubId ? 'epub' : 'pdf';
          data = [{ ...doc, id: target, title: format.toUpperCase() + ' workspace fixture',
            file_format: format, file_url: api + (target === outlinedId ? '/reader-outlined.pdf' : target === longPdfId ? '/reader-long.pdf' : target === fixedEpubId ? '/reader-fixed.epub' : '/reader-fixture.' + format), chapters: [], chapter_count: 0 }];
        } else {
          data=target===id?[doc]:target===hidden&&requestAccount===a?[{...doc,id:hidden,title:'Account A private story',origin:'user_upload',visibility:'private',uploaded_by:a}]:[];
        }
      }else data=url.searchParams.get('origin')?(state.workspaceCatalog ? [{...doc,title:'Catalog fixture',origin:'catalog_import',chapters:undefined}] : []):[{...doc,chapters:undefined}];
    }else if(path.endsWith('/reading_location_bookmarks')){
      if(req.method()==='POST'){
        state.bookmarks.unshift({ id:crypto.randomUUID(), user_id:requestAccount, location_version:1,
          created_at:new Date().toISOString(), pdf_page:null, epub_cfi:null,
          txt_chapter_index:null, txt_chapter_progress:null, ...body });
        return route.fulfill({status:201,body:''});
      }
      if(req.method()==='DELETE'){
        state.bookmarks=state.bookmarks.filter(row=>row.user_id!==requestAccount || url.searchParams.get('id')!==`eq.${row.id}`);
        return route.fulfill({status:204});
      }
      if (state.bookmarkGate) await state.bookmarkGate;
      data=state.bookmarks.filter(row=>row.user_id===requestAccount).map(row=>({
        ...row, document: {...doc, id:row.document_id, title:row.format.toUpperCase()+' workspace fixture', file_format:row.format},
      }));
    }else if(path.endsWith('/reading_progress')){
      data = [...progressByDocument.values()].filter(row => row.user_id === requestAccount);
    }else if(path.endsWith('/rpc/save_reading_position')){
      const key = requestAccount + ':' + body.p_document_id;
      const row = {id:body.p_document_id,user_id:requestAccount,document_id:body.p_document_id,position:body.p_position,
        chapter_index:body.p_chapter_index,scroll_percent:body.p_scroll_percent,revision:body.p_expected_revision + 1,
        mutation_id:body.p_mutation_id,updated_at:new Date().toISOString()};
      state.saved.push(body);
      progressByDocument.set(key, row);
      data = {accepted:true,row};
    }
    return route.fulfill({json:data});
  });
  const page=await context.newPage();page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(60000);
  page.on('pageerror',e=>errors.push(e.message));
  const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
  const go=async path=>{await page.goto(origin+base+path.replace(/^\//,''),{waitUntil:'domcontentloaded'});await page.locator('#root[inert]').waitFor({state:'detached'});};
  const login=async email=>{await page.locator('#root[inert]').waitFor({state:'detached'});await page.getByPlaceholder('you@example.com').fill(email);await page.getByPlaceholder('At least 6 characters').fill('qa-password');await page.locator('form button[type="submit"]').click();};
  return {context,page,state,origin,go,login};
}
async function verifyModeratorRequests({ page, state, go }) {
  await page.getByRole('heading', {name: 'Catalog access required'}).waitFor();
  const resumeTab = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await go('/profile');
  const profileRequests = page.getByRole('region', {name:'Moderator access'});
  const apply = profileRequests.getByRole('button', {name:'Request moderator access',exact:true});
  const requestDialog = page.getByRole('dialog', {name:'Request moderator access'});
  const reasonField = requestDialog.getByLabel('Reason (required)');
  const submitRequest = requestDialog.getByRole('button', {name:'Submit request',exact:true});
  const requestReason = 'I would like to help review library catalogue changes.';
  await page.setViewportSize({width:390,height:844});
  const categoryProfile = page.getByRole('region', {name:'Book category requests', exact:true});
  const pendingCategories = categoryProfile.getByRole('region', {name:'Pending requests', exact:true});
  await pendingCategories.getByText('You have no requests awaiting review.').waitFor();
  assert.equal(await categoryProfile.getByText('Existing decision', {exact:true}).count(), 0);
  await categoryProfile.getByRole('button', {name:'Request a book category', exact:true}).click();
  const submitCategory = page.getByRole('dialog', {name:'Request a book category', exact:true});
  const categoryName = submitCategory.getByLabel('Category name', {exact:true});
  assert.equal(await categoryName.evaluate(element => element === document.activeElement), true);
  await categoryName.fill('Graphic novels');
  await submitCategory.getByLabel('Reason (optional)').fill('More ways to find illustrated stories.');
  state.categorySubmissionUnavailable = true;
  await submitCategory.getByRole('button', {name:'Submit request', exact:true}).click();
  await submitCategory.getByRole('alert').filter({hasText:'Category submission unavailable'}).waitFor();
  assert.equal(await categoryName.inputValue(), 'Graphic novels');
  assert.equal(await submitCategory.getByLabel('Reason (optional)').inputValue(), 'More ways to find illustrated stories.');
  state.categorySubmissionUnavailable = false;
  await submitCategory.getByRole('button', {name:'Submit request', exact:true}).click();
  await submitCategory.waitFor({state:'hidden'});
  await page.getByRole('status').filter({hasText:'Category request submitted.'}).waitFor();
  await pendingCategories.getByText('Graphic novels', {exact:true}).waitFor();
  await apply.click();
  await requestDialog.getByRole('heading', {name:'Request moderator access'}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.keyboard.press('Escape');
  await requestDialog.waitFor({state:'hidden'});
  assert.equal(await apply.evaluate(element => element === document.activeElement), true);
  await apply.click();
  await reasonField.fill('Too short');
  assert.equal(await submitRequest.isDisabled(), true);
  await reasonField.fill(requestReason);
  state.dropProfileSubmissionResponse = true;
  await submitRequest.click();
  await requestDialog.getByRole('alert').getByText('Could not confirm your request. Try again.').waitFor();
  assert.equal(await reasonField.inputValue(), requestReason);
  await submitRequest.click();
  const withdraw = profileRequests.getByRole('button', {name:'Cancel pending request',exact:true});
  await withdraw.waitFor();
  await profileRequests.getByText('Pending', {exact:true}).waitFor();
  assert.equal(state.profileSubmissions.length, 2);
  assert.deepEqual(state.profileSubmissions[0], state.profileSubmissions[1]);
  assert.equal(state.profileModeratorHistory.get(a).length, 1);

  await page.reload({waitUntil:'domcontentloaded'});
  await withdraw.click();
  const cancelDialog = page.getByRole('dialog', {name:'Cancel moderator request',exact:true});
  await cancelDialog.getByRole('button', {name:'Confirm cancellation',exact:true}).click();
  await profileRequests.getByText('Cancelled', {exact:true}).waitFor();
  await apply.waitFor();

  const profileHistory = state.profileModeratorHistory.get(a);
  profileHistory.unshift({
    ...profileHistory[0], request_id:crypto.randomUUID(), status:'rejected',
    reason:'I am applying again to help with the catalog.',
    rejection_reason:'Please complete the catalog training first.',
  });
  state.profileCooldown = '2099-02-23T12:00:00Z';
  await resumeTab();
  await profileRequests.getByText('Rejected', {exact:true}).waitFor();
  await profileRequests.getByText(/Please complete the catalog training first/).waitFor();
  await profileRequests.getByText(/You can apply again on/).waitFor();
  assert.equal(await apply.count(), 0);

  state.profileRequestReadFailed = true;
  await profileRequests.getByRole('button', {name:'Refresh request status',exact:true}).click();
  await profileRequests.getByRole('alert').getByText(/Could not load moderator requests/).waitFor();
  state.profileRequestReadFailed = false;
  await profileRequests.getByRole('button', {name:'Retry moderator requests',exact:true}).click();
  await profileRequests.getByText(/You can apply again on/).waitFor();

  profileHistory.unshift({
    ...profileHistory[0], request_id:crypto.randomUUID(), status:'approved',
    reason:'I have finished the catalog training.', rejection_reason:null,
  });
  state.profileCooldown = null;
  state.catalogRole = 'catalog_moderator';
  await resumeTab();
  await profileRequests.getByText('Current access · Catalog moderator', {exact:true}).waitFor();
  await profileRequests.getByText('Approved', {exact:true}).waitFor();
  assert.equal(await apply.count(), 0);
  state.catalogRole = 'user';
  state.profileCooldown = '2099-02-24T12:00:00Z';
  await resumeTab();
  await profileRequests.getByText('Current access · Reader', {exact:true}).waitFor();
  await profileRequests.getByText('Approved', {exact:true}).waitFor();
  await profileRequests.getByText(/You can apply again on/).waitFor();

  for (let index = 0; index < 25; index++) {
    profileHistory.unshift({
      request_id:crypto.randomUUID(), status:'cancelled', reason:'Earlier request ' + index,
      created_at:new Date(Date.UTC(2027, 0, 1, index)).toISOString(), resolved_at:'2027-02-01T00:00:00Z',
      rejection_reason:null,
    });
  }
  await profileRequests.getByRole('button', {name:'Refresh request status',exact:true}).click();
  await profileRequests.getByRole('button', {name:'Next',exact:true}).click();
  await profileRequests.getByText('Page 2', {exact:true}).waitFor();
  await profileRequests.getByText(requestReason, {exact:true}).waitFor();
  await profileRequests.getByRole('button', {name:'Previous',exact:true}).click();
  await profileRequests.getByText('Page 1', {exact:true}).waitFor();

  await page.evaluate(async () => {
    const {supabase} = await import('/src/infrastructure/supabase/client.ts');
    await supabase.auth.signInWithPassword({email:'b@example.test',password:'qa-password'});
  });
  await page.getByRole('button', {name:'Account B',exact:true}).waitFor();
  await go('/profile');
  await profileRequests.getByText('No moderator requests yet.', {exact:true}).waitFor();
  assert.equal(await profileRequests.getByText(requestReason, {exact:true}).count(), 0);
  await page.evaluate(async () => {
    const {supabase} = await import('/src/infrastructure/supabase/client.ts');
    await supabase.auth.signInWithPassword({email:'a@example.test',password:'qa-password'});
  });
  await page.getByRole('button', {name:'Account A',exact:true}).waitFor();
  await page.setViewportSize({width:1280,height:900});
  await go('/admin/catalog');
  console.log('PASS: Profile moderator requests, focus, idempotent retry, cancellation, cooldown, paging, and account isolation.');
  state.catalogRole = 'admin';
  await resumeTab();
  await page.getByRole('heading', {name: 'Catalog maintenance'}).waitFor();
  let releaseRole;
  const holdRole = () => { state.catalogRoleResponse = new Promise(resolve => { releaseRole = resolve; }); };
  holdRole();
  await go('/admin/catalog');
  const deniedHeading = page.getByRole('heading', {name: 'Catalog access required'});
  const maintenanceHeading = page.getByRole('heading', {name: 'Catalog maintenance'});
  await page.getByText('Checking administrator access…', {exact: true}).waitFor();
  assert.equal(await deniedHeading.count(), 0);
  const pendingRole = () => page.waitForRequest(req => new URL(req.url()).pathname.endsWith('/rpc/current_catalog_role'));
  releaseRole();
  await maintenanceHeading.waitFor();
  assert.equal(await page.getByRole('button', {name:'Manage Book Categories', exact:true}).count(), 0);
  holdRole();
  await Promise.all([pendingRole(), page.evaluate(async () => {
    const {supabase} = await import('/src/infrastructure/supabase/client.ts');
    await supabase.auth.signInWithPassword({email:'a@example.test',password:'qa-password'});
  })]);
  assert.equal(await maintenanceHeading.isVisible(), true);
  assert.equal(await deniedHeading.count(), 0);
  releaseRole();
  await page.getByRole('button', {name:'Account A', exact:true}).click();
  await page.getByRole('button', {name:'Administration', exact:true}).click();
  const adminHeading = page.getByRole('heading', {name:'Administration', exact:true});
  await adminHeading.waitFor();
  await page.locator('#root[inert]').waitFor({state:'detached'});
  assert.equal(await adminHeading.evaluate(element => element.closest('main').contains(document.activeElement)), true);
  const registeredCount = page.locator('dt', {hasText:'Registered users'}).locator('xpath=following-sibling::dd');
  await registeredCount.filter({hasText:/^26$/}).waitFor();
  const pendingCount = page.locator('dt', {hasText:'Pending moderator requests'}).locator('xpath=following-sibling::dd');
  await pendingCount.filter({hasText:/^1$/}).waitFor();
  state.pendingCountUnavailable = true;
  await page.getByRole('button', {name:'Refresh counts'}).click();
  await pendingCount.filter({hasText:/^Unavailable$/}).waitFor();
  state.pendingCountUnavailable = false;
  await page.getByRole('button', {name:'Retry pending moderator requests'}).click();
  await pendingCount.filter({hasText:/^1$/}).waitFor();
  state.workspaceUnavailable = true;
  await page.getByRole('button', {name:'Refresh counts'}).click();
  await registeredCount.filter({hasText:/^Unavailable$/}).waitFor();
  state.workspaceUnavailable = false;
  await page.getByRole('button', {name:'Retry dashboard counts'}).click();
  await registeredCount.filter({hasText:/^26$/}).waitFor();

  state.categoriesUnavailable = true;
  await page.getByRole('link', {name:'Open Categories'}).press('Enter');
  await page.waitForURL('**/admin/categories');
  const categoriesHeading = page.getByRole('heading', {name:'Book Categories', level:1});
  await categoriesHeading.waitFor();
  await page.getByRole('alert').filter({hasText:'Category service unavailable'}).waitFor();
  state.categoriesUnavailable = false;
  state.categoriesEmpty = true;
  await page.getByRole('button', {name:'Retry categories', exact:true}).click();
  await page.getByText('No categories found.', {exact:true}).waitFor();
  state.categoriesEmpty = false;
  await page.reload({waitUntil:'domcontentloaded'});
  await categoriesHeading.waitFor();
  await page.getByText('Others · Fallback', {exact:true}).waitFor();
  assert.equal(await page.getByRole('button', {name:'Edit Others', exact:true}).count(), 0);
  await page.getByRole('button', {name:'Edit Science', exact:true}).click();
  assert.equal(await page.getByLabel('Category name', {exact:true}).inputValue(), 'Science');
  const saveCategory = page.getByRole('button', {name:'Save category', exact:true});
  await page.getByLabel('Active', {exact:true}).uncheck();
  await saveCategory.click();
  const deactivate = page.getByRole('dialog', {name:'Deactivate Science', exact:true});
  await deactivate.getByText(/Assigned books will move to Others/).waitFor();
  await deactivate.getByRole('button', {name:'Cancel', exact:true}).click();
  assert.equal(state.bookCategoryWrites.length, 0);
  await saveCategory.click();
  await deactivate.getByRole('button', {name:'Deactivate category', exact:true}).click();
  await page.getByRole('status').filter({hasText:'Category deactivated.'}).waitFor();
  await page.getByText('Science · Inactive', {exact:true}).waitFor();
  assert.deepEqual(state.bookCategoryWrites.at(-1), {p_id:id,p_label:'Science',p_sort_order:20,p_active:false});

  await page.getByRole('button', {name:'Edit Science', exact:true}).click();
  await page.getByLabel('Active', {exact:true}).check();
  await page.getByLabel('Category name', {exact:true}).fill('Natural Science');
  await page.getByLabel('Display order', {exact:true}).fill('30');
  const maintenanceTab = page.getByRole('tab', {name:'Category maintenance'});
  const requestsTab = page.getByRole('tab', {name:'Request review'});
  await maintenanceTab.press('ArrowRight');
  assert.equal(await requestsTab.getAttribute('aria-selected'), 'true');
  assert.equal(await requestsTab.evaluate(tab => tab === document.activeElement), true);
  assert.equal(await saveCategory.isVisible(), false);

  await page.getByRole('heading', {name:'Decision history', exact:true}).waitFor();
  await page.getByRole('region', {name:'Decision history', exact:true}).getByText(/Already approved/).waitFor();
  await page.setViewportSize({width:390,height:560});
  const openCategoryReview = page.getByRole('button', {name:'Review Reader category fixture', exact:true});
  await openCategoryReview.click();
  const categoryReview = page.getByRole('dialog', {name:'Review Reader category fixture'});
  const panel = categoryReview.locator('form');
  const panelBounds = await panel.boundingBox();
  assert.ok(panelBounds && panelBounds.y > 0 && panelBounds.y + panelBounds.height <= 560, 'Review panel fits the short viewport');
  assert.ok(panelBounds.x >= 12 && panelBounds.x + panelBounds.width <= 378, 'Review panel has side gutters');
  await page.keyboard.press('Escape');
  await categoryReview.waitFor({state:'hidden'});
  assert.equal(await openCategoryReview.evaluate(element => element === document.activeElement), true);
  await openCategoryReview.click();
  const rejectCategory = categoryReview.getByRole('button', {name:'Save decision', exact:true});
  assert.equal(await rejectCategory.isDisabled(), true);
  await categoryReview.getByLabel('Decision', {exact:true}).selectOption('reject');
  assert.equal(await rejectCategory.isDisabled(), true);
  const reviewNote = categoryReview.getByLabel('Reason shown to the reader (required)');
  await reviewNote.fill('This belongs in an existing category.');
  state.categoryReviewUnavailable = true;
  await rejectCategory.click();
  await categoryReview.getByRole('alert').filter({hasText:'Category review unavailable'}).waitFor();
  assert.equal(await reviewNote.inputValue(), 'This belongs in an existing category.');
  state.categoryReviewUnavailable = false;
  await rejectCategory.click();
  await categoryReview.waitFor({state:'hidden'});
  await page.getByRole('status').filter({hasText:'Request rejected.'}).waitFor();
  await page.getByRole('region', {name:'Decision history', exact:true})
    .getByText(/This belongs in an existing category/).waitFor();
  assert.equal(await page.getByRole('button', {name:'Review Reader category fixture', exact:true}).count(), 0);

  await page.getByRole('button', {name:'Review Graphic novels', exact:true}).click();
  const approveCategory = page.getByRole('dialog', {name:'Review Graphic novels', exact:true});
  await approveCategory.getByLabel('Decision', {exact:true}).selectOption('approve');
  await approveCategory.getByLabel('Note shown to the reader (optional)').fill('Your category is now available.');
  await approveCategory.getByRole('button', {name:'Save decision', exact:true}).click();
  await approveCategory.waitFor({state:'hidden'});
  await page.getByRole('status').filter({hasText:'Category approved.'}).waitFor();
  await page.getByText('No pending category requests.', {exact:true}).waitFor();
  await page.setViewportSize({width:1280,height:900});

  await requestsTab.press('Home');
  assert.equal(await maintenanceTab.getAttribute('aria-selected'), 'true');
  assert.equal(await page.getByLabel('Category name', {exact:true}).inputValue(), 'Natural Science');
  await saveCategory.click();
  await page.getByRole('status').filter({hasText:'Category saved.'}).waitFor();
  await page.getByText('Natural Science · Active', {exact:true}).waitFor();
  assert.deepEqual(state.bookCategoryWrites.at(-1), {p_id:id,p_label:'Natural Science',p_sort_order:30,p_active:true});
  await page.goBack();
  await adminHeading.waitFor();
  await page.goForward();
  await categoriesHeading.waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('link', {name:'Back to administration'}).click();
  await adminHeading.waitFor();
  await page.locator('#root[inert]').waitFor({state:'detached'});
  await page.setViewportSize({width:1280,height:900});

  await page.getByRole('link', {name:'Open Featured Picks'}).press('Enter');
  await page.waitForURL('**/admin/featured-picks');
  const featuredHeading = page.getByRole('heading', {name:'Featured Picks', exact:true, level:1});
  await featuredHeading.waitFor();
  await page.getByText(/Published fixture/).waitFor();
  await page.reload({waitUntil:'domcontentloaded'});
  await featuredHeading.waitFor();
  await page.getByText(/Published fixture/).waitFor();
  await page.goBack();
  await adminHeading.waitFor();
  await page.goForward();
  await featuredHeading.waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const searchPicks = page.getByRole('searchbox', {name:'Search eligible books'});
  await page.getByRole('button', {name:'Replace pick 2: Unavailable pick'}).click();
  assert.equal(await searchPicks.evaluate(element => element === document.activeElement), true);
  await searchPicks.fill('Absent title');
  await searchPicks.press('Enter');
  await page.getByText('No eligible books match this search.').waitFor();
  await searchPicks.fill('Replacement fixture');
  await searchPicks.press('Enter');
  await page.getByRole('button', {name:'Use Replacement fixture as replacement'}).click();
  const pickList = page.getByRole('list', {name:'Display order'});
  await pickList.getByRole('listitem', {name:'Position 2: Replacement fixture'}).waitFor();
  await page.getByRole('button', {name:'Move Replacement fixture up'}).press('Enter');
  await pickList.getByRole('listitem', {name:'Position 1: Replacement fixture'}).waitFor();
  await page.getByRole('status').filter({hasText:'Replacement fixture moved to position 1 of 5.'}).waitFor();
  const shortRow = pickList.getByRole('listitem', {name:'Position 1: Replacement fixture'});
  const longRow = pickList.getByRole('listitem', {name:/A long featured book title/});
  for (const width of [390, 1100]) {
    await page.setViewportSize({width,height:844});
    const alignments = await Promise.all([shortRow,longRow].map(async row => {
      const cover = await row.locator('img').boundingBox();
      const up = await row.getByRole('button', {name:/^Move .* up$/}).boundingBox();
      const replace = await row.getByRole('button', {name:/^Replace pick/}).boundingBox();
      assert.equal(up.y, replace.y, 'Action buttons share a row');
      if (width === 390) assert.ok(up.y >= cover.y + cover.height, 'Mobile actions sit below details');
      else assert.ok(Math.abs(up.y + up.height / 2 - cover.y - cover.height / 2) < 2, 'Desktop actions center on details');
      return [cover.x, up.x, replace.x];
    }));
    assert.deepEqual(alignments[0], alignments[1], 'Covers and action columns align across rows');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }

  const publishPicks = page.getByRole('button', {name:'Publish picks'});
  const initialPicks = [...state.featuredIds];
  const draft = [hidden,id,pdfId,epubId,outlinedId];
  state.featuredPublishFailed = true;
  await publishPicks.click();
  await page.getByRole('alert').filter({hasText:'Featured publishing temporarily unavailable.'}).waitFor();
  assert.deepEqual(state.featuredIds, initialPicks, 'Failed publish leaves the saved order intact');
  assert.deepEqual(state.featuredPublishes.at(-1), {p_expected_ids:initialPicks,p_document_ids:draft});
  await shortRow.waitFor();
  state.featuredPublishFailed = false;
  const winningOrder = [outlinedId,id,pdfId,epubId,hidden];
  state.featuredIds = winningOrder;
  await publishPicks.click();
  await page.getByRole('alert').filter({hasText:'Published picks changed. Reload the saved picks to continue.'}).waitFor();
  assert.equal(await publishPicks.isDisabled(), true);
  await shortRow.waitFor();
  const reloadPicks = page.getByRole('button', {name:'Reload saved picks'});
  assert.match(await reloadPicks.getAttribute('aria-describedby'), /featured-reload-help/);
  await reloadPicks.click();
  await pickList.getByRole('listitem', {name:'Position 1: Fourth eligible fixture'}).waitFor();
  await page.getByRole('button', {name:'Move Fourth eligible fixture down'}).click();
  await publishPicks.click();
  await page.getByRole('status').filter({hasText:'Featured picks published.'}).waitFor();
  const publishedOrder = [id,outlinedId,pdfId,epubId,hidden];
  assert.deepEqual(state.featuredIds, publishedOrder);
  assert.deepEqual(state.featuredPublishes.at(-1), {p_expected_ids:winningOrder,p_document_ids:publishedOrder});

  await go('/discover');
  const covers = page.getByRole('group', {name:'Featured book covers'});
  await covers.getByRole('button', {name:/Published fixture/}).waitFor();
  assert.deepEqual(await covers.locator('button strong').allTextContents(), [
    'Published fixture','Fourth eligible fixture','A long featured book title that wraps with the cover and aligned buttons',
    'Third eligible fixture','Replacement fixture',
  ]);
  await go('/admin/featured-picks');
  await pickList.getByRole('listitem', {name:'Position 1: Published fixture'}).waitFor();
  console.log('PASS: Featured Picks row alignment, publish toasts, stale recovery, and the saved Discover order.');
  await page.getByRole('link', {name:'Back to administration'}).click();
  await adminHeading.waitFor();
  await page.locator('#root[inert]').waitFor({state:'detached'});
  await page.setViewportSize({width:1280,height:900});

  await page.getByRole('link', {name:'Open Users'}).press('Enter');
  await page.waitForURL('**/admin/users');
  const usersHeading = page.getByRole('heading', {name:'Users', exact:true, level:1});
  await usersHeading.waitFor();
  const userTable = page.getByRole('table', {name:'Registered accounts'});
  const accountsTab = page.getByRole('tab', {name:'Registered accounts', exact:true});
  const usersRequestsTab = page.getByRole('tab', {name:'Moderator requests', exact:true});
  assert.deepEqual(await userTable.getByRole('columnheader').allTextContents(), ['Account', 'Role', 'Created', 'Actions']);
  const usersBack = page.getByRole('link', {name:'Back to administration', exact:true});
  const [headingBox, backBox] = await Promise.all([usersHeading.boundingBox(), usersBack.boundingBox()]);
  assert.ok(backBox.x + backBox.width <= headingBox.x && Math.abs(backBox.y - headingBox.y) <= 4);
  await page.getByText('Protected account', {exact:true}).filter({visible:true}).waitFor();
  await page.getByRole('button', {name:'Next', exact:true}).click();
  await page.getByText('Registered user 26', {exact:true}).waitFor();
  const historyButton = page.getByRole('button', {name:'Access history for Registered user 26'});
  await historyButton.click();
  const history = page.getByRole('dialog', {name:'Moderator access history'});
  await history.getByText('Catalog training complete', {exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await history.waitFor({state:'hidden'});
  assert.equal(await historyButton.evaluate(element => element === document.activeElement), true);
  await page.getByRole('button', {name:'Previous', exact:true}).click();
  await page.getByText('Protected account', {exact:true}).filter({visible:true}).waitFor();
  await page.getByRole('searchbox', {name:'Name or email'}).fill('account-26@');
  await page.getByRole('button', {name:'Search', exact:true}).click();
  await page.getByText('Registered user 26', {exact:true}).waitFor();
  await page.getByRole('combobox', {name:'Role'}).selectOption('admin');
  await page.getByText('No users match your filters.', {exact:true}).waitFor();
  await accountsTab.press('ArrowRight');
  await page.getByRole('tabpanel', {name:'Moderator requests', exact:true}).waitFor();
  assert.equal(await usersRequestsTab.evaluate(tab => document.activeElement === tab), true);
  await page.getByLabel('Request status', {exact:true}).selectOption('history');
  await usersRequestsTab.press('Home');
  assert.equal(await page.getByRole('searchbox', {name:'Name or email'}).inputValue(), 'account-26@');
  assert.equal(await page.getByRole('combobox', {name:'Role'}).inputValue(), 'admin');
  await accountsTab.press('End');
  assert.equal(await page.getByLabel('Request status', {exact:true}).inputValue(), 'history');
  await page.goBack();
  await adminHeading.waitFor();
  await page.goForward();
  await page.getByRole('heading', {name:'Users', exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText('Protected account', {exact:true}).filter({visible:true}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(await userTable.getByRole('columnheader').allTextContents(), ['Account', 'Actions']);
  const protectedActions = page.getByRole('button', {name:'Actions for Workspace administrator', exact:true});
  await protectedActions.click();
  assert.equal(await page.getByRole('button', {name:/moderator access for Workspace administrator/}).count(), 0);
  await page.getByRole('button', {name:'Access history for Workspace administrator', exact:true}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await protectedActions.getAttribute('aria-expanded'), 'false');
  assert.equal(await protectedActions.evaluate(element => element === document.activeElement), true);
  await page.setViewportSize({width:1280,height:900});
  const grantButton = page.getByRole('button', {name:'Grant moderator access for Registered user 2', exact:true});
  const revokeButton = page.getByRole('button', {name:'Revoke moderator access for Registered user 2', exact:true});
  await grantButton.click();
  const grant = page.getByRole('dialog', {name:'Grant moderator access', exact:true});
  const reason = grant.getByLabel('Reason (required)');
  const confirmGrant = grant.getByRole('button', {name:'Confirm grant'});
  await reason.fill('   ');
  assert.equal(await confirmGrant.isDisabled(), true);
  await reason.fill('  Catalog volunteer approved  ');
  state.failAccess = true;
  await confirmGrant.click();
  await grant.getByRole('alert').getByText(/did not confirm/).waitFor();
  assert.equal(await reason.inputValue(), '  Catalog volunteer approved  ');
  state.failAccess = false;
  let allowSave;
  state.holdAccess = new Promise(resolve => { allowSave = resolve; });
  await confirmGrant.click();
  await grant.getByText('Saving moderator access…', {exact:true}).waitFor();
  assert.equal(await confirmGrant.isDisabled(), true);
  await page.keyboard.press('Escape');
  assert.equal(await grant.isVisible(), true);
  allowSave();
  state.holdAccess = undefined;
  await history.getByText('Catalog volunteer approved', {exact:true}).waitFor();
  assert.equal(state.accessRequests.length, 2);
  assert.deepEqual(state.accessRequests[1], {
    p_target:workspaceUsers[1].user_id,p_enabled:true,p_expected_revision:0,p_reason:'Catalog volunteer approved',
  });
  await history.getByRole('button', {name:'Close', exact:true}).click();
  await revokeButton.click();
  const revoke = page.getByRole('dialog', {name:'Revoke moderator access', exact:true});
  await revoke.getByLabel('Reason (required)').fill('Temporary duty ended');
  state.staleAccess = true;
  await revoke.getByRole('button', {name:'Confirm revoke'}).click();
  await revoke.getByRole('alert').getByText(/Moderator access changed/).waitFor();
  assert.equal(await revoke.getByRole('button', {name:'Confirm revoke'}).count(), 0);
  state.staleAccess = false;
  await revoke.getByRole('button', {name:'Refresh user'}).click();
  await revokeButton.click();
  await revoke.getByLabel('Reason (required)').fill('Temporary duty ended');
  await revoke.getByRole('button', {name:'Confirm revoke'}).click();
  await history.getByText('Temporary duty ended', {exact:true}).waitFor();
  assert.equal(state.accessRequests.at(-1).p_expected_revision, 1);
  await history.getByRole('button', {name:'Close', exact:true}).click();
  await grantButton.waitFor();
  console.log('PASS: moderator grant and revoke UI, required reason, failed save retry, stale revision, and audit refresh.');

  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button', {name:'Actions for Registered user 3', exact:true}).click();
  const reviewButton = page.getByRole('button', {name:'Review moderator request for Registered user 3',exact:true});
  assert.equal(await page.getByRole('button', {name:'Grant moderator access for Registered user 3',exact:true}).count(), 0);
  await reviewButton.click();
  assert.equal(await usersRequestsTab.getAttribute('aria-selected'), 'true');
  const reviewDialog = page.getByRole('dialog', {name:'Moderator request details'});
  await reviewDialog.getByText('Ready to help inspect catalog changes.', {exact:true}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await reviewDialog.getByLabel('Decision', {exact:true}).selectOption('approved');
  const saveDecision = reviewDialog.getByRole('button', {name:'Save decision',exact:true});
  assert.equal(await saveDecision.isDisabled(), true);
  await reviewDialog.getByLabel('Decision reason (required)').fill('A private approval rationale.');
  await reviewDialog.getByLabel('Decision', {exact:true}).selectOption('rejected');
  assert.equal(await reviewDialog.getByLabel('Reason shown to applicant (required)').inputValue(), '');
  await reviewDialog.getByLabel('Decision', {exact:true}).selectOption('approved');
  await reviewDialog.getByLabel('Decision reason (required)').fill('Training verified.');
  await reviewDialog.getByLabel('Internal note (optional)').fill('Private review note.');
  state.staleRequestReview = true;
  await saveDecision.click();
  await reviewDialog.getByRole('alert').getByText(/Moderator access changed/).waitFor();
  await reviewDialog.getByRole('button', {name:'Refresh request',exact:true}).click();
  assert.equal(await reviewDialog.getByLabel('Decision reason (required)').inputValue(), 'Training verified.');
  await saveDecision.click();
  await page.getByText('Request approved and moderator access granted.', {exact:true}).waitFor();
  assert.equal(state.reviewSubmissions.at(-1).p_expected_revision, 1);

  await page.getByLabel('Request status', {exact:true}).selectOption('history');
  await page.getByRole('button', {name:'View decision',exact:true}).first().click();
  await reviewDialog.getByText(/Private review note/).waitFor();
  assert.equal(await saveDecision.count(), 0);
  await reviewDialog.getByRole('button', {name:'Close',exact:true}).click();
  await page.getByRole('navigation', {name:'Moderator request pages'}).getByRole('button', {name:'Next',exact:true}).click();
  await page.getByRole('navigation', {name:'Moderator request pages'}).getByText('Page 2', {exact:true}).waitFor();
  await page.getByLabel('Request status', {exact:true}).selectOption('approved');
  await page.getByRole('button', {name:'View decision',exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation', {name:'Moderator request pages'}).count(), 0);

  await page.setViewportSize({width:1280,height:900});
  await accountsTab.click();
  await page.getByRole('button', {name:'Revoke moderator access for Registered user 3',exact:true}).waitFor();
  await page.getByRole('button', {name:'Grant moderator access for Registered user 4',exact:true}).click();
  const manualGrant = page.getByRole('dialog', {name:'Grant moderator access',exact:true});
  await manualGrant.getByLabel('Reason (required)').fill('Manual catalog grant.');
  state.addReviewRequest(3, 'Application submitted while grant dialog was open.');
  await manualGrant.getByRole('button', {name:'Confirm grant',exact:true}).click();
  await reviewDialog.getByText(/Application submitted while grant dialog was open/).waitFor();
  await reviewDialog.getByLabel('Decision', {exact:true}).selectOption('rejected');
  await reviewDialog.getByLabel('Reason shown to applicant (required)').fill('Complete the catalog training first.');
  await saveDecision.click();
  await page.getByText('Request rejected.', {exact:true}).waitFor();
  assert.equal(await page.getByLabel('Request status', {exact:true}).inputValue(), 'approved');
  await page.getByLabel('Request status', {exact:true}).selectOption('pending');
  await page.getByText('No moderator requests are pending.', {exact:true}).waitFor();
  await page.getByLabel('Request status', {exact:true}).selectOption('rejected');
  await page.getByRole('button', {name:'View decision',exact:true}).click();
  await reviewDialog.getByText(/Complete the catalog training first/).waitFor();
  await page.keyboard.press('Escape');
  await reviewDialog.waitFor({state:'hidden'});
  await go('/admin');
  await pendingCount.filter({hasText:/^0$/}).waitFor();
  const refresh = page.getByRole('button', {name:'Refresh counts',exact:true});
  const [adminBox, refreshBox] = await Promise.all([adminHeading.boundingBox(), refresh.boundingBox()]);
  assert.ok(refreshBox.x > adminBox.x + adminBox.width && Math.abs(refreshBox.y - adminBox.y) <= 4);
  const themeToggle = page.getByRole('button', {name:'Dark theme', exact:true});
  const readContrast = () => refresh.evaluate(button => {
    const { color, backgroundColor } = getComputedStyle(button);
    const luminance = value => value.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(channel => {
      const ratio = Number(channel) / 255;
      return ratio <= 0.04045 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4;
    }).reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0);
    const light = luminance(color), surface = luminance(backgroundColor);
    return (Math.max(light, surface) + 0.05) / (Math.min(light, surface) + 0.05);
  });
  for (const dark of [false, true]) {
    if (dark) await themeToggle.click();
    assert.equal(await themeToggle.getAttribute('aria-pressed'), String(dark));
    assert.ok(await readContrast() >= 4.5);
    await refresh.hover();
    assert.ok(await readContrast() >= 4.5);
    await refresh.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await refresh.evaluate(button => button.matches(':focus-visible')), true);
    let finishSummary;
    state.adminSummaryHold = new Promise(resolve => { finishSummary = resolve; });
    await refresh.click();
    assert.equal(await refresh.isDisabled(), true);
    assert.equal(await refresh.evaluate(button => getComputedStyle(button).opacity), '0.6');
    finishSummary();
    state.adminSummaryHold = null;
    await refresh.waitFor();
    await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(button => button.textContent === 'Refresh counts')?.disabled);
  }
  await themeToggle.click();
  await go('/admin/users');
  await page.getByRole('heading', {name:'Users',exact:true}).waitFor();
  console.log('PASS: moderator review queue, count recovery, decision history, stale retry, and manual grant handoff.');
  await page.setViewportSize({width:1280,height:900});

  state.catalogRole = 'catalog_moderator';
  state.workspaceCatalog = true;
  await resumeTab();
  await page.getByRole('heading', {name:'Administrator access required'}).waitFor();
  await page.getByRole('button', {name:'Account A', exact:true}).click();
  assert.equal(await page.getByRole('button', {name:'Administration', exact:true}).count(), 0);
  await page.getByRole('button', {name:'Catalog management', exact:true}).click();
  await page.getByRole('heading', {name:'Catalog management'}).waitFor();
  await go('/admin/featured-picks');
  const adminRequired = page.getByRole('heading', {name:'Administrator access required'});
  await adminRequired.waitFor();
  assert.equal(await featuredHeading.count(), 0);
  const categoryReads = state.categoryAdminReads;
  await go('/admin/categories');
  await adminRequired.waitFor();
  assert.equal(await categoriesHeading.count(), 0);
  state.catalogRole = 'user';
  await go('/admin/categories');
  await adminRequired.waitFor();
  assert.equal(state.categoryAdminReads, categoryReads);
  await go('/profile');
  await categoryProfile.getByRole('region', {name:'Decision history', exact:true})
    .getByText(/Your category is now available/).waitFor();
  assert.equal(await categoryProfile.getByText('Reader category fixture', {exact:true}).count(), 0);
  await go('/upload');
  await page.getByRole('button', {name:'Graphic novels', exact:true}).waitFor();
  console.log('PASS: Category request toasts, mobile review layout, decision history, Profile status, category picker, and role denials.');
  await go('/admin/featured-picks');
  await adminRequired.waitFor();
  assert.equal(await page.getByRole('button', {name:'Publish picks'}).count(), 0);
  state.catalogRole = 'catalog_moderator';
  await go('/admin/catalog');
  await page.getByRole('heading', {name:'Catalog management'}).waitFor();
  await page.getByRole('button', {name:'Inspect deletion impact for Catalog fixture'}).click();
  await page.getByText('2 users with bookmarks', {exact:true}).waitFor();
  console.log('PASS: Featured Picks keyboard entry, refresh and history, mobile layout, and reader/moderator denial.');
  state.catalogRole = 'user';
  await resumeTab();
  await page.getByRole('heading', {name:'Catalog access required'}).waitFor();
  assert.equal(await page.getByRole('dialog', {name:'Deletion impact'}).count(), 0);
  console.log('PASS: administrator dashboard, users paging and history, mobile overflow, and moderator route revocation.');
}

async function verifyNavigation({ context, page, state, origin, go }) {
  for(const path of ['/','/bookmarks','/reading-list','/upload','/profile','/my-uploads','/documents','/admin','/admin/users','/admin/catalog','/admin/featured-picks','/admin/categories']){
    await go(path);await page.getByRole('button',{name:'Account A',exact:true}).waitFor();
    await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Account A',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,path);
  }
  await go('/');await page.getByRole('button',{name:'Bookmarks',exact:true}).first().click();
  await page.waitForURL('**/bookmarks');await page.getByRole('button',{name:'Reading List',exact:true}).first().click();
  await page.waitForURL('**/reading-list');await page.goBack();await page.waitForURL('**/bookmarks');await page.goForward();await page.waitForURL('**/reading-list');
  console.log('PASS: all view routes survive refresh; Back/Forward follows navigation.');
  await go('/?status=reading');
  await page.getByRole('searchbox', { name: 'Search library' }).fill('Navigation story');
  await page.getByRole('group', { name: 'Filter by category' }).getByRole('button', { name: 'Fiction', exact: true }).click();
  const libraryUrl = page.url();
  await page.locator('.collection-card').getByRole('button', { name: 'Open Navigation story', exact: true }).click();
  await page.getByRole('button', { name: 'Back to library', exact: true }).waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Back to library', exact: true }).click();
  await page.waitForURL(libraryUrl);
  await page.getByRole('group', { name: 'Filter by reading status' }).getByRole('button', { name: 'Reading', pressed: true }).waitFor();
  await page.getByRole('group', { name: 'Filter by category' }).getByRole('button', { name: 'Fiction', pressed: true }).waitFor();
  assert.equal(await page.getByRole('searchbox', { name: 'Search library' }).inputValue(), 'Navigation story');
  await go('/bookmarks');
  await go('/read/' + id);
  await page.getByRole('button', { name: 'Back to library', exact: true }).click();
  await page.waitForURL(origin + '/');
  await page.goBack();
  await page.waitForURL(origin + '/bookmarks');
  console.log('PASS: reader Back restores Library filters through refresh and replaces originless direct links.');
  const enterFocus = page.getByRole('button', { name: 'Enter fullscreen', exact: true });
  const exitFocus = page.getByRole('button', { name: 'Exit fullscreen', exact: true });
  await go('/read/' + pdfId);
  const pdfPage = page.getByRole('textbox', { name: 'Current PDF page' });
  const pdfZoom = page.getByRole('textbox', { name: 'PDF zoom percentage' });
  const pdfArea = page.getByRole('region', { name: 'PDF reading area' });
  const rail = page.getByRole('group', { name: 'PDF view controls' });
  await pdfArea.locator('[data-pdf-page="1"] .textLayer').waitFor({ state: 'attached' });
  assert.equal(await pdfZoom.inputValue(), '100');
  await rail.getByRole('button', { name: 'Continuous scroll', exact: true, pressed: true }).waitFor();
  await rail.getByRole('button', { name: 'Two-page view', exact: true, pressed: false }).waitFor();
  assert(await pdfArea.evaluate(element => {
    const area = element.getBoundingClientRect();
    const header = document.querySelector('.reader-header').getBoundingClientRect();
    const progressBar = document.querySelector('.reader-progress').getBoundingClientRect();
    const canvas = element.querySelector('canvas').getBoundingClientRect();
    return header.height === 56 && progressBar.height === 3 && Math.abs(progressBar.top - header.bottom) < 1
      && Math.abs(area.top - progressBar.bottom) < 1 && Math.abs(canvas.left + canvas.width / 2 - (area.left + area.width / 2)) < 2;
  }));
  await page.getByRole('button', { name: 'Open contents', exact: true }).click();
  const pdfContents = page.getByRole('complementary', { name: 'Contents' });
  await pdfContents.getByText('No contents available for this book.').waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await rail.getByRole('button', { name: 'Switch to dark reader theme' }).click();
  assert.equal(await page.locator('html').getAttribute('data-app-theme'), 'dark');
  assert.match(await pdfArea.locator('canvas').first().evaluate(canvas => getComputedStyle(canvas).filter), /invert/);
  assert.equal(await pdfContents.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(0, 0, 0)');
  const progressDot = page.locator('.reader-progress-dot');
  const markerFace = progressDot.locator('.reader-progress-marker-face');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.reader-progress-dot .reader-progress-marker-face')).backgroundColor === 'rgb(235, 180, 118)');
  assert.equal(await progressDot.locator('svg').evaluate(icon => getComputedStyle(icon).visibility), 'hidden');
  await progressDot.hover();
  await page.waitForFunction(() => document.querySelector('.reader-progress-dot .reader-progress-marker-face').getBoundingClientRect().width > 15.95);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.reader-progress-dot .reader-progress-marker-face')).backgroundColor === 'rgb(0, 0, 0)');
  await progressDot.locator('.ui-tooltip').waitFor();
  const lightMode = rail.getByRole('button', { name: 'Switch to light reader theme' });
  await lightMode.hover();
  await lightMode.locator('.ui-tooltip').waitFor();
  await lightMode.click();
  await page.waitForFunction(() => {
    const face = document.querySelector('.reader-progress-dot .reader-progress-marker-face');
    const bounds = face?.getBoundingClientRect();
    return bounds && Math.abs(bounds.width - 7) < 0.05 && Math.abs(bounds.height - 7) < 0.05;
  });
  assert(await progressDot.evaluate(dot => {
    const hitArea = dot.getBoundingClientRect();
    const header = document.querySelector('.reader-header');
    const track = dot.parentElement;
    return hitArea.width === 24 && hitArea.height === 24
      && hitArea.top < header.getBoundingClientRect().bottom
      && Number(getComputedStyle(track).zIndex) > Number(getComputedStyle(header).zIndex);
  }));
  await progressDot.hover();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.reader-progress-dot .reader-progress-marker-face')).backgroundColor === 'rgb(255, 255, 255)');
  assert.equal(await markerFace.evaluate(face => getComputedStyle(face).borderTopColor), 'rgb(128, 80, 25)');
  assert.equal(await markerFace.evaluate(face => getComputedStyle(face).borderTopWidth), '1px');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open contents', exact: true }).waitFor();

  async function edit(control, value, expected) {
    await control.fill(value);
    await control.press('Enter');
    assert.equal(await control.inputValue(), expected);
  }
  await edit(pdfPage, '-3', '1');
  await edit(pdfPage, '99', '2');
  await edit(pdfZoom, '500', '300');
  await rail.getByRole('button', { name: 'Fit page', exact: true }).click();
  const fitPageZoom = await pdfZoom.inputValue();
  await edit(pdfZoom, '0', fitPageZoom);
  await rail.getByRole('button', { name: 'Two-page view', exact: true }).click();
  await pdfArea.locator('[data-pdf-page="1"] canvas').waitFor();
  await pdfArea.locator('[data-pdf-page="2"] canvas').waitFor();
  await rail.getByRole('button', { name: 'Two-page view', exact: true, pressed: true }).waitFor();
  await rail.getByRole('button', { name: 'Two-page view', exact: true }).click();
  await rail.getByRole('button', { name: 'Fit width', exact: true }).click();
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.reader-pdf-scrollport');
    return viewport.scrollWidth <= viewport.clientWidth;
  });
  await edit(pdfPage, '1', '1');
  await pdfArea.evaluate(element => element.scrollTo(0, element.scrollHeight));
  await page.waitForFunction(() => document.querySelector('input[aria-label="Current PDF page"]')?.value === '2');
  await enterFocus.click();
  await exitFocus.waitFor();
  assert(await page.evaluate(() => !document.fullscreenEnabled || !!document.fullscreenElement));
  assert.equal(await pdfPage.inputValue(), '2');
  await exitFocus.click();
  await enterFocus.waitFor();
  await page.setViewportSize({ width: 375, height: 800 });
  assert.equal((await page.getByRole('banner').boundingBox()).height, 56);
  const bookActions = page.getByRole('button', { name: 'Book actions', exact: true });
  await bookActions.focus();
  assert(await bookActions.evaluate(button => {
    const track = button.closest('.reader-header-controls').getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    return bounds.left >= track.left - 1 && bounds.right <= track.right + 1
      && document.documentElement.scrollWidth <= innerWidth;
  }));
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.reader-pdf-scrollport');
    const second = viewport.querySelector('[data-pdf-page="2"]').parentElement;
    return Math.abs(viewport.scrollTop - second.offsetTop) < 2 && second.getBoundingClientRect().width < 375;
  });
  assert.equal(await pdfPage.inputValue(), '2');
  await page.setViewportSize({ width: 1280, height: 900 });
  const positionSaved = page.getByText('Position saved', { exact: true });
  await positionSaved.waitFor({ state: 'attached' });
  assert.equal(state.saved.filter(saved => saved.p_document_id === pdfId).at(-1).p_position.page, 2);

  await go('/read/' + outlinedId);
  const contentsToggle = page.getByRole('button', { name: 'Open contents', exact: true });
  const progress = page.getByRole('progressbar', { name: 'Reading progress' });
  await rail.waitFor();
  assert.equal(Math.round((await rail.boundingBox()).width), 40);
  const fitWidth = rail.getByRole('button', { name: 'Fit width', exact: true });
  const fitPage = rail.getByRole('button', { name: 'Fit page', exact: true });
  const spreadView = rail.getByRole('button', { name: 'Two-page view', exact: true });
  const continuousScroll = rail.getByRole('button', { name: 'Continuous scroll', exact: true });
  assert.equal(await pdfZoom.inputValue(), '100');
  assert.equal(await spreadView.getAttribute('aria-pressed'), 'false');
  assert.equal(await continuousScroll.getAttribute('aria-pressed'), 'true');
  await fitWidth.hover();
  const fitWidthTooltip = fitWidth.locator('.ui-tooltip');
  await fitWidthTooltip.waitFor();
  assert.equal(await fitWidthTooltip.textContent(), 'Fit width');
  assert.equal(await pdfZoom.evaluate(element => getComputedStyle(element).textAlign), 'center');
  assert(await pdfZoom.evaluate(element => element.parentElement.textContent.includes('%')));
  await page.getByText('Total pages: 4', { exact: true }).waitFor();
  await contentsToggle.click();
  const contentsEntries = page.getByRole('region', { name: 'Contents entries' });
  const sectionTwo = contentsEntries.getByRole('button', { name: /Section two/ });
  const partTwo = contentsEntries.getByRole('button', { name: /Part two/ });
  await contentsEntries.getByRole('button', { name: 'Collapse Part one', exact: true }).click();
  await sectionTwo.waitFor({ state: 'hidden' });
  assert.equal(await pdfPage.inputValue(), '1');
  await contentsEntries.getByRole('button', { name: 'Expand Part one', exact: true }).click();
  await sectionTwo.click();
  await contentsEntries.locator('[aria-current="location"]').getByText('Section two').waitFor();
  assert.equal(await pdfPage.inputValue(), '2');
  assert.equal(await progress.getAttribute('aria-valuenow'), '50');
  assert.equal((await progress.boundingBox()).height, 3);
  assert.notEqual(await progress.evaluate(element => getComputedStyle(element).boxShadow), 'none');
  await rail.getByRole('button', { name: 'Two-page view', exact: true }).click();
  await rail.getByRole('button', { name: 'Continuous scroll', exact: true, pressed: true }).waitFor();
  assert.equal(await pdfPage.inputValue(), '2');
  assert.deepEqual(await pdfArea.locator('.pdf-page-row').evaluateAll(rows => rows.map(row => row.children.length)), [2, 2]);
  await pdfArea.evaluate(element => element.scrollTo(0, element.scrollHeight));
  await contentsEntries.locator('[aria-current="location"]').getByText('Part two').waitFor();
  assert.equal(await partTwo.getAttribute('aria-current'), 'location');
  assert.equal(await pdfPage.inputValue(), '3');
  assert.equal(await progress.getAttribute('aria-valuenow'), '75');
  await edit(pdfPage, '4', '4');
  assert.equal(await progress.getAttribute('aria-valuenow'), '100');
  await fitWidth.click();
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.reader-pdf-scrollport');
    return viewport.scrollWidth <= viewport.clientWidth;
  });
  await edit(pdfZoom, '300', '300');
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.reader-pdf-scrollport');
    return viewport.scrollWidth > viewport.clientWidth;
  });
  await pdfArea.hover();
  const beforeHorizontalPan = await pdfArea.evaluate(viewport => viewport.scrollLeft);
  await page.mouse.wheel(beforeHorizontalPan > 40 ? -120 : 120, 0);
  await page.waitForFunction(previous =>
    Math.abs(document.querySelector('.reader-pdf-scrollport').scrollLeft - previous) > 1, beforeHorizontalPan);
  assert(await contentsEntries.evaluate(element => {
    const heading = element.previousElementSibling;
    return heading?.classList.contains('reader-contents-heading') && getComputedStyle(element).overflowY === 'auto';
  }));

  await positionSaved.waitFor({ state: 'attached' });
  await continuousScroll.click();
  await positionSaved.waitFor({ state: 'attached' });
  const latestOutlinePosition = () => state.saved.filter(saved => saved.p_document_id === outlinedId).at(-1).p_position;
  assert.deepEqual(latestOutlinePosition(), {
    version: 1, format: 'pdf', page: 4, view: { mode: 'manual', scale: 3 }, layout: { spread: true, continuous: false },
  });

  await page.getByRole('button', { name: 'Back to library', exact: true }).click();
  await page.getByRole('heading', { name: 'My Library', exact: true }).waitFor();
  await go('/read/' + pdfId);
  await fitWidth.waitFor();
  assert.equal(await fitWidth.getAttribute('aria-pressed'), 'true');
  assert.equal(await spreadView.getAttribute('aria-pressed'), 'false');
  assert.equal(await continuousScroll.getAttribute('aria-pressed'), 'true');
  assert.equal(await pdfPage.inputValue(), '2');

  await go('/read/' + outlinedId);
  await rail.waitFor();
  assert.equal(await pdfPage.inputValue(), '4');
  assert.equal(await pdfZoom.inputValue(), '300');
  assert.equal(await spreadView.getAttribute('aria-pressed'), 'true');
  assert.equal(await continuousScroll.getAttribute('aria-pressed'), 'false');
  await fitPage.click();
  await positionSaved.waitFor({ state: 'attached' });
  assert.deepEqual(latestOutlinePosition().view, { mode: 'page' });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await fitPage.waitFor();
  assert.equal(await fitPage.getAttribute('aria-pressed'), 'true');
  assert.equal(await spreadView.getAttribute('aria-pressed'), 'true');
  assert.equal(await continuousScroll.getAttribute('aria-pressed'), 'false');
  assert.equal(await pdfPage.inputValue(), '4');
  await page.setViewportSize({ width: 1280, height: 900 });
  console.log('PASS: PDFs restore per-book layout, page, manual zoom and fit modes after Back and reload.');

  await go('/read/' + longPdfId);
  const waitForLongPage = async (number, rowStart = number) => {
    await pdfArea.locator(`[data-pdf-page="${number}"] .textLayer`).getByText(`Fixture page ${number}`, { exact: true }).waitFor({ state: 'attached' });
    await page.waitForFunction(({ number, rowStart }) => {
      const viewport = document.querySelector('.reader-pdf-scrollport');
      const row = viewport?.querySelector(`[data-pdf-page="${rowStart}"]`)?.parentElement;
      const pageInput = document.querySelector('input[aria-label="Current PDF page"]');
      if (!viewport || !row || pageInput?.value !== String(number)) return false;
      return viewport.firstElementChild?.dataset.layout === 'paged' || Math.abs(viewport.scrollTop - row.offsetTop) < 2;
    }, { number, rowStart });
  };
  await waitForLongPage(1);
  await fitWidth.click();
  await edit(pdfPage, '77', '77');
  await waitForLongPage(77);
  await edit(pdfPage, 'abc', '77');
  await pdfPage.fill('9');
  await pdfPage.press('Escape');
  assert.equal(await pdfPage.inputValue(), '77');
  await pdfPage.press('Tab');
  await pdfArea.focus();
  await pdfArea.press('End');
  await waitForLongPage(129);
  await pdfArea.press('ArrowLeft');
  await waitForLongPage(128);
  await pdfArea.press('Home');
  await waitForLongPage(1);
  await edit(pdfPage, '999', '129');
  await waitForLongPage(129);
  await edit(pdfPage, '-5', '1');
  await waitForLongPage(1);

  await edit(pdfPage, '77', '77');
  await spreadView.click();
  await fitPage.click();
  await waitForLongPage(77);
  await page.setViewportSize({ width: 390, height: 844 });
  await waitForLongPage(77);
  await page.setViewportSize({ width: 844, height: 390 });
  await waitForLongPage(77);
  await page.setViewportSize({ width: 1280, height: 900 });
  await continuousScroll.click();
  for (const target of ['31', '103', '67', '116']) {
    await pdfPage.fill(target);
    await pdfPage.press('Enter');
  }
  await edit(pdfZoom, '300', '300');
  await waitForLongPage(116, 115);
  assert.deepEqual(await pdfArea.locator('.pdf-page-slot:has(canvas)').evaluateAll(pages => pages.map(slot => slot.dataset.pdfPage)), ['115', '116']);
  await positionSaved.waitFor({ state: 'attached' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForLongPage(116, 115);
  assert.equal(await pdfZoom.inputValue(), '300');
  assert.equal(await spreadView.getAttribute('aria-pressed'), 'true');
  assert.equal(await continuousScroll.getAttribute('aria-pressed'), 'false');
  const withinPageWrite = page.waitForResponse(response => response.ok()
    && response.url().endsWith('/rpc/save_reading_position')
    && response.request().postDataJSON()?.p_document_id === longPdfId
    && response.request().postDataJSON()?.p_position?.pageOffset > 0);
  await pdfArea.hover({ position: { x: 80, y: 80 } });
  await page.mouse.wheel(0, 300);
  await page.waitForFunction(() => document.querySelector('.reader-pdf-scrollport').scrollTop > 0);
  assert.equal(await pdfPage.inputValue(), '116');

  await withinPageWrite;
  await page.waitForFunction(() => document.querySelector('.reader-position-status')?.textContent === 'Position saved');
  const savedWithinPage = state.saved.filter(save => save.p_document_id === longPdfId).at(-1).p_position;
  assert(savedWithinPage.pageOffset > 0);
  const viewportOffset = await pdfArea.evaluate(area => area.scrollTop);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForLongPage(116, 115);
  await page.waitForFunction(offset =>
    Math.abs((document.querySelector('.reader-pdf-scrollport')?.scrollTop ?? 0) - offset) < 2, viewportOffset);

  await fitPage.click();
  await pdfArea.focus();
  await pdfArea.press('ArrowDown');
  await waitForLongPage(117);
  await pdfArea.press('ArrowUp');
  await waitForLongPage(115);
  const wheel = deltaY => pdfArea.dispatchEvent('wheel', { deltaY, bubbles: true, cancelable: true });
  for (const delta of [14, 14, 16, 50, 30, 10]) await wheel(delta);
  await waitForLongPage(117);
  // Let the first gesture's inertia finish before starting another gesture.
  await page.waitForTimeout(220);
  await pdfArea.hover({ position: { x: 80, y: 80 } });
  await page.mouse.wheel(0, -120);
  await waitForLongPage(115);
  await spreadView.click();
  await pdfArea.focus();
  await pdfArea.press('ArrowDown');
  await waitForLongPage(116);
  await continuousScroll.click();
  const scrollTop = await pdfArea.evaluate(area => area.scrollTop);
  await pdfArea.hover({ position: { x: 80, y: 80 } });
  await page.mouse.wheel(0, 60);
  await page.waitForFunction(top => document.querySelector('.reader-pdf-scrollport').scrollTop > top, scrollTop);
  assert.equal(await pdfPage.inputValue(), '116');
  console.log('PASS: fitted paged PDFs translate keys and wheel gestures into page or spread turns and preserve native panning.');
  console.log('PASS: long rotated and mixed-size PDF retains the active page through jumps, fit, rotation, rapid changes and reopen.');

  await rail.getByRole('button', { name: 'Switch to dark reader theme' }).click();
  await page.getByRole('button', { name: 'Back to library', exact: true }).click();
  await page.getByRole('heading', { name: 'My Library', exact: true }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-app-theme'), 'dark');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'My Library', exact: true }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-app-theme'), 'dark');
  await go('/read/' + epubId);
  await page.frameLocator('.reader-epub-stage iframe').getByRole('heading', { name: 'First chapter', exact: true }).waitFor();
  assert.match(await page.locator('.reader-epub-stage iframe').first().evaluate(iframe => getComputedStyle(iframe).filter), /invert/);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('lumiere:set-theme', { detail: 'system' })));
  const epubChapter = page.locator('[data-epub-chapter]');
  const epubArea = page.getByRole('region', { name: 'EPUB reading area' });
  await page.waitForFunction(() => document.querySelector('[data-epub-chapter]')?.textContent === 'Chapter 1 of 2');
  assert.equal(await epubChapter.innerText(), 'Chapter 1 of 2');
  await page.frameLocator('.reader-epub-stage iframe').getByRole('heading', { name: 'First chapter', exact: true }).click();
  await page.keyboard.press('PageDown');
  const secondChapter = page.frameLocator('.reader-epub-stage iframe').getByRole('heading', { name: 'Second chapter', exact: true });
  await secondChapter.waitFor();
  await page.getByRole('button', { name: 'Previous EPUB chapter', exact: true }).click();
  await page.frameLocator('.reader-epub-stage iframe').getByRole('heading', { name: 'First chapter', exact: true }).waitFor();
  await epubArea.press('ArrowRight');
  await secondChapter.waitFor();
  await page.getByRole('button', { name: 'Previous EPUB chapter', exact: true }).click();
  await page.getByRole('button', { name: 'Next EPUB chapter', exact: true }).click();
  await secondChapter.waitFor();
  await page.waitForFunction(() => document.querySelector('[data-epub-chapter]')?.textContent === 'Chapter 2 of 2');
  const singleScroller = epubArea.locator('.epub-container');
  await page.waitForFunction(() => {
    const viewport = document.querySelector('[data-epub-mode="single"] .epub-container');
    return viewport && viewport.scrollHeight > viewport.clientHeight + 100
      && Math.abs(viewport.getBoundingClientRect().right - document.documentElement.clientWidth) < 2
      && getComputedStyle(viewport).overflowX === 'hidden';
  });
  await singleScroller.hover({ position: { x: 60, y: 80 } });
  await page.mouse.wheel(0, 180);
  await page.waitForFunction(() => document.querySelector('.reader-epub-view .epub-container')?.scrollTop > 0);
  const beforePageDown = await singleScroller.evaluate(element => element.scrollTop);
  // Focus is still on the reader chrome after the chapter jump.
  await page.keyboard.press('PageDown');
  await page.waitForFunction(top => document.querySelector('.reader-epub-view .epub-container')?.scrollTop > top, beforePageDown);
  const beforeArrowUp = await singleScroller.evaluate(element => element.scrollTop);
  await epubArea.press('ArrowUp');
  await page.waitForFunction(top => document.querySelector('.reader-epub-view .epub-container')?.scrollTop < top, beforeArrowUp);
  assert.equal(await epubChapter.innerText(), 'Chapter 2 of 2');
  await page.getByRole('button', { name: 'Previous EPUB chapter', exact: true }).click();
  await page.frameLocator('.reader-epub-stage iframe').getByRole('heading', { name: 'First chapter', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Next EPUB chapter', exact: true }).click();
  await secondChapter.waitFor();

  await page.getByRole('button', { name: 'Open contents', exact: true }).click();
  const epubContents = page.getByRole('complementary', { name: 'Contents' });
  await epubContents.getByRole('button', { name: 'One', exact: true }).waitFor();
  assert.equal(await epubContents.locator('.reader-contents-disclosure-space').count(), 0);
  await secondChapter.waitFor();
  await epubContents.getByRole('button', { name: 'Close contents', exact: true }).click();
  await secondChapter.waitFor();
  await enterFocus.click();
  await exitFocus.waitFor();
  await secondChapter.waitFor();
  await exitFocus.click();
  await enterFocus.waitFor();
  await page.setViewportSize({ width: 375, height: 800 });
  await page.waitForFunction(() => {
    const reader = document.querySelector('.reader-epub-view');
    const viewport = reader?.querySelector('.epub-container');
    return reader && viewport && reader.clientWidth <= innerWidth && Math.abs(viewport.getBoundingClientRect().width - reader.clientWidth) <= 2;
  });
  await secondChapter.waitFor();
  await page.setViewportSize({ width: 1280, height: 900 });
  console.log('PASS: PDF page and EPUB chapter survive focus mode and a narrow viewport.');
  const epubRail = page.getByRole('group', { name: 'EPUB view controls' });
  const epubSpread = epubRail.getByRole('button', { name: 'Two-page view' });
  const epubSepia = epubRail.getByRole('button', { name: 'Sepia' });
  const epubFrame = page.locator('.reader-epub-view iframe').first();
  await epubSepia.click();
  assert.match(await epubFrame.evaluate(iframe => getComputedStyle(iframe).filter), /sepia/);
  assert.equal(await page.locator('html').getAttribute('data-app-theme'), 'light');
  await epubSepia.click();
  await page.waitForFunction(() => document.querySelector('.reader-epub-view')?.clientWidth > 900);
  await epubSpread.click();
  await page.waitForFunction(() => {
    const reader = document.querySelector('.reader-epub-view');
    const column = parseFloat(reader?.querySelector('iframe')?.contentDocument?.body?.style.columnWidth);
    return reader && column > 0 && column < reader.clientWidth * 0.75;
  });
  await secondChapter.waitFor();
  assert.equal(await epubSpread.getAttribute('aria-pressed'), 'true');
  assert.equal(await epubRail.getByRole('button', { name: 'Continuous scroll' }).count(), 0);
  const spreadScroller = page.locator('[data-epub-mode="spread"] .reader-epub-view[aria-busy="false"] .epub-container');
  await page.waitForFunction(() => {
    const viewport = document.querySelector('[data-epub-mode="spread"] .epub-container');
    return viewport && getComputedStyle(viewport).overflowX === 'auto' && viewport.scrollWidth > viewport.clientWidth + 100;
  });
  const spreadStart = await spreadScroller.evaluate(element => element.scrollLeft);
  await spreadScroller.hover({ position: { x: 70, y: 110 } });
  await page.mouse.wheel(0, 220);
  await page.waitForFunction(start => document.querySelector('[data-epub-mode="spread"] .epub-container')?.scrollLeft > start, spreadStart);
  await epubSpread.click();
  await page.locator('[data-epub-mode="single"] .reader-epub-view[aria-busy="false"]').waitFor();
  await secondChapter.waitFor();
  await go('/read/' + fixedEpubId);
  await page.frameLocator('.reader-epub-view iframe').getByRole('heading', { name: 'First chapter', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Next EPUB chapter', exact: true }).waitFor();
  assert(await epubSpread.isDisabled());
  console.log('PASS: EPUB chapter scrolling and keyboard movement, complete spread scrolling, right-edge scrollbar, sepia, and fixed-layout fallback.');
  const bookmarkTrigger = page.getByRole('button', { name:'Bookmarks', exact:true });
  const bookmarkPanel = page.getByRole('complementary', { name:'Bookmarks', exact:true });
  const saveLocation = bookmarkPanel.getByRole('button',{ name:/Save current location/ });
  const saveBookmarkInReader = async () => {
    await bookmarkTrigger.click();
    await saveLocation.click();
    await bookmarkPanel.getByRole('button',{name:/^Saved/}).waitFor();
    assert(await bookmarkPanel.getByRole('heading',{name:'Bookmarks'}).evaluate(heading => {
      const { paddingTop, paddingBottom } = getComputedStyle(heading.parentElement);
      return paddingTop === paddingBottom && parseFloat(paddingTop) > 0;
    }));
    await page.keyboard.press('Escape');
  };

  await go('/read/' + pdfId);
  await pdfArea.locator('canvas').first().waitFor();
  await edit(pdfPage, '1', '1');
  const quickBookmark = page.getByRole('button',{name:'Bookmark current location',exact:true});
  const savedDot = number => page.getByRole('button', { name: `Saved Bookmark · Page ${number}`, exact: true, pressed: true });
  await quickBookmark.click();
  await savedDot(1).waitFor();
  assert.equal(await savedDot(1).locator('svg').getAttribute('fill'), 'currentColor');
  await edit(pdfPage, '2', '2');
  const firstPageMarker = page.getByRole('button',{name:'Go to saved bookmark · Page 1',exact:true});
  await firstPageMarker.waitFor();
  await quickBookmark.click();
  await savedDot(2).waitFor();
  const pdfBookmarks = state.bookmarks.filter(row => row.document_id === pdfId);
  assert.deepEqual(pdfBookmarks.map(row => row.pdf_page), [2, 1]);
  await positionSaved.waitFor({state:'attached'});
  const pdfWrites = state.saved.filter(row => row.p_document_id === pdfId).length;
  await firstPageMarker.click();
  await page.waitForFunction(() => document.querySelector('input[aria-label="Current PDF page"]')?.value === '1');
  await savedDot(1).waitFor();
  const secondPageMarker = page.getByRole('button',{name:'Go to saved bookmark · Page 2',exact:true});
  await secondPageMarker.waitFor();
  await bookmarkTrigger.click();
  await bookmarkPanel.getByRole('button',{name:'Remove bookmark: Page 2',exact:true}).click();
  const deletePrompt = page.getByRole('dialog',{name:'Remove bookmark',exact:true});
  await deletePrompt.getByRole('button',{name:'Cancel',exact:true}).click();
  await bookmarkPanel.getByRole('button',{name:'Remove bookmark: Page 2',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  const bookmarkGate = Promise.withResolvers();
  state.bookmarkGate = bookmarkGate.promise;
  try {
    await go('/read/' + pdfId + '/bookmark/' + pdfBookmarks[1].id);
    await pdfArea.waitFor();
    const loader = page.locator('.reader-stage .reader-loading');
    await loader.waitFor();
    assert.equal(await page.getByRole('progressbar', { name: 'Reading progress' }).count(), 0);
    assert.equal(await page.getByText('Opening bookmark…', {exact:true}).count(), 0);
    const loadingText = loader.locator('.reader-loading-message');
    const firstMessage = await loadingText.textContent();
    await page.waitForFunction(first => document.querySelector('.reader-loading-message')?.textContent !== first, firstMessage);
  } finally {
    state.bookmarkGate = null;
    bookmarkGate.resolve();
  }
  await page.waitForFunction(() => document.querySelector('input[aria-label="Current PDF page"]')?.value === '1');
  assert.equal(state.saved.filter(row => row.p_document_id === pdfId).length, pdfWrites);

  await edit(pdfZoom, '300', '300');
  await pdfArea.locator('[data-pdf-page="1"] canvas').waitFor();
  const saveAfterBookmarkScroll = page.waitForResponse(response => response.ok()
    && response.url().endsWith('/rpc/save_reading_position')
    && response.request().postDataJSON()?.p_document_id === pdfId
    && response.request().postDataJSON()?.p_position?.pageOffset > 0);
  await pdfArea.evaluate(viewport => { viewport.scrollTop += 240; });
  const bookmarkScrollResponse = await saveAfterBookmarkScroll;
  assert.equal(bookmarkScrollResponse.request().postDataJSON().p_position.page, 1);
  const bookmarkScrollTop = await pdfArea.evaluate(viewport => viewport.scrollTop);
  await go('/read/' + pdfId);
  await page.waitForFunction(offset => {
    const viewport = document.querySelector('.reader-pdf-scrollport');
    return viewport && Math.abs(viewport.scrollTop - offset) < 2;
  }, bookmarkScrollTop);

  for (const pdf_page of [110, 111, 113, 116]) {
    state.bookmarks.unshift({
      id: crypto.randomUUID(), user_id: a, document_id: longPdfId, location_version: 1,
      format: 'pdf', pdf_page, created_at: new Date().toISOString(),
    });
  }
  await go('/read/' + longPdfId);
  const cluster = page.getByRole('button', { name:/^3 overlapping bookmarks/ });
  await cluster.waitFor();
  const clusterBox = await cluster.boundingBox();
  assert.equal(await page.getByRole('slider', { name:'Seek reading progress', exact:true }).count(), 0);
  const separateMarker = page.getByRole('button', { name:'Go to saved bookmark · Page 116', exact:true });
  await edit(pdfPage, '109', '109');
  await separateMarker.waitFor();
  assert.deepEqual(await cluster.boundingBox(), clusterBox, 'Moving the current position keeps the saved cluster stationary');
  assert(await progressDot.evaluate(dot => {
    const marker = dot.getBoundingClientRect();
    const fill = dot.parentElement.querySelector('.reader-progress-fill').getBoundingClientRect();
    const bar = dot.parentElement.getBoundingClientRect();
    const rings = [...dot.querySelectorAll('.reader-progress-pulse i')].map(ring => getComputedStyle(ring));
    return Math.abs(marker.left + marker.width / 2 - fill.right) < 1
      && Math.abs(marker.top + marker.height / 2 - (bar.top + bar.height / 2)) < 1
      && Math.abs(fill.left - bar.left) < 1 && rings.length === 4
      && rings.every(ring => ring.width === '18px' && ring.animationName === 'reader-progress-pulse');
  }), 'The current marker and its pulse stay anchored to the end of the progress fill');
  const dotBox = await progressDot.boundingBox();
  assert.equal(Math.round(clusterBox.y - dotBox.y), 16, 'Saved bookmarks hang below the current position');
  await cluster.hover();
  const clusterItems = page.getByRole('group', { name:/^3 overlapping bookmarks/ });
  await clusterItems.getByRole('button', { name:'Page 110', exact:true }).waitFor();
  assert.equal(await progressDot.locator('svg').evaluate(icon => getComputedStyle(icon).visibility), 'visible');
  await page.waitForFunction(() => document.querySelector('.reader-progress-dot .reader-progress-marker-face')?.getBoundingClientRect().width > 15.95);
  assert.equal(await progressDot.locator('svg').evaluate(icon => icon.getBoundingClientRect().width), 9);
  assert.notEqual(await cluster.locator('.reader-progress-marker-face').evaluate(face => getComputedStyle(face).boxShadow), 'none');
  await clusterItems.getByRole('button', { name:'Page 111', exact:true }).click();
  await page.waitForFunction(() => document.querySelector('input[aria-label="Current PDF page"]')?.value === '111');
  await cluster.getByText('3', { exact:true }).waitFor();
  const advancedBox = await cluster.boundingBox();
  assert(advancedBox.x > clusterBox.x, 'The cluster moves forward to the active saved position');
  const activeDotBox = await progressDot.boundingBox();
  assert(Math.abs(advancedBox.x - activeDotBox.x) < 1, 'The cluster follows the current dot');
  const separateBox = await separateMarker.boundingBox();
  assert.equal(separateBox.y, advancedBox.y, 'Saved markers share one hanging height');
  assert(separateBox.x >= advancedBox.x + advancedBox.width - 0.1, 'Nearby marks keep separate hit areas');
  await progressDot.hover();
  await progressDot.locator('.ui-tooltip').waitFor({ state:'visible' });
  assert.equal(await progressDot.locator('svg').getAttribute('fill'), 'currentColor');
  assert.equal(await cluster.getAttribute('data-current'), 'true');
  await cluster.hover();
  await clusterItems.getByRole('button', { name:'Saved Bookmark · Page 111' }).waitFor();
  await cluster.focus();
  await page.keyboard.press('Escape');
  await clusterItems.waitFor({ state:'hidden' });
  await edit(pdfPage, '112', '112');
  assert.deepEqual(await cluster.boundingBox(), advancedBox, 'The cluster stays at the last active bookmark after reading on');
  await edit(pdfPage, '110', '110');
  assert.deepEqual(await cluster.boundingBox(), clusterBox, 'The cluster moves backward to the earlier bookmark');
  await cluster.press('Enter');
  await clusterItems.getByRole('button', { name:'Page 113', exact:true }).click();
  await page.waitForFunction(() => document.querySelector('input[aria-label="Current PDF page"]')?.value === '113');
  const lastMemberBox = await cluster.boundingBox();
  assert(lastMemberBox.x > advancedBox.x, 'The stack follows a chained bookmark beyond its first marker width');

  await go('/read/' + epubId);
  const firstChapter = page.frameLocator('.reader-epub-stage iframe').getByRole('heading', { name:'First chapter', exact:true });
  await secondChapter.waitFor();
  await page.getByRole('button', { name:'Previous EPUB chapter', exact:true }).click();
  await firstChapter.waitFor();
  await saveBookmarkInReader();
  const epubBookmark = state.bookmarks.find(row => row.document_id === epubId);
  assert.match(epubBookmark.epub_cfi, /^epubcfi\(/);
  await page.getByRole('button', { name:'Next EPUB chapter', exact:true }).click();
  await secondChapter.waitFor();
  const chapterScroller = page.locator('.reader-epub-view .epub-container');
  await chapterScroller.hover();
  await page.mouse.wheel(0, 360);
  await page.waitForFunction(() => document.querySelector('.reader-epub-view .epub-container')?.scrollTop > 200);
  await saveBookmarkInReader();
  await chapterScroller.hover();
  const earlyScroll = await chapterScroller.evaluate(el => el.scrollTop);
  await page.mouse.wheel(0, 900);
  await page.waitForFunction(top => document.querySelector('.reader-epub-view .epub-container')?.scrollTop > top + 500, earlyScroll);
  await saveBookmarkInReader();
  const sameChapter = state.bookmarks.filter(row => row.document_id === epubId && row.epub_chapter === 2);
  assert.equal(sameChapter.length, 2);
  assert.notEqual(sameChapter[0].epub_cfi, sameChapter[1].epub_cfi);
  assert(sameChapter[0].epub_chapter_progress > sameChapter[1].epub_chapter_progress);
  await page.getByRole('button', { name:`Go to saved bookmark · Chapter 2 · ${Math.round(sameChapter[1].epub_chapter_progress * 100)}%`, exact:true }).waitFor();
  await positionSaved.waitFor({state:'attached'});
  const epubWrites = state.saved.filter(row => row.p_document_id === epubId).length;
  await go('/read/' + epubId + '/bookmark/' + epubBookmark.id);
  await firstChapter.waitFor();
  assert.equal(state.saved.filter(row => row.p_document_id === epubId).length, epubWrites);
  await go('/read/' + epubId + '/bookmark/' + pdfBookmarks[1].id);
  await page.getByText('This bookmark is unavailable.', { exact:true }).waitFor();
  await page.getByRole('button',{name:'Resume reading',exact:true}).click();
  await secondChapter.waitFor();
  await go('/bookmarks');
  const board = page.locator('.collection-shell .location-bookmark-groups');
  assert.equal(await board.evaluate(element => getComputedStyle(element).columnCount), '3');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await board.evaluate(element => getComputedStyle(element).columnCount), '1');
  await page.setViewportSize({width:1280,height:900});
  const bookFilter = page.getByRole('combobox',{name:'Filter by book'});
  await bookFilter.selectOption(epubId);
  await page.getByRole('region',{name:'EPUB workspace fixture',exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'PDF workspace fixture',exact:true}).count(), 0);
  const laterLabel = `Open bookmark: Chapter 2 · ${Math.round(sameChapter[0].epub_chapter_progress * 100)}%`;
  const earlierLabel = `Open bookmark: Chapter 2 · ${Math.round(sameChapter[1].epub_chapter_progress * 100)}%`;
  await page.getByRole('searchbox',{name:'Search bookmarks'}).fill('Chapter 2');
  const chapterLinks = page.getByRole('button',{name:/Open bookmark: Chapter 2/});
  assert.deepEqual(await chapterLinks.evaluateAll(elements => elements.map(element=>element.getAttribute('aria-label'))), [laterLabel, earlierLabel]);
  await page.getByRole('combobox',{name:'Sort bookmarks'}).selectOption('oldest');
  assert.deepEqual(await chapterLinks.evaluateAll(elements => elements.map(element=>element.getAttribute('aria-label'))), [earlierLabel, laterLabel]);
  await page.getByRole('button',{name:earlierLabel,exact:true}).click();
  await page.waitForURL(url => url.pathname.endsWith('/bookmark/' + sameChapter[1].id));
  await page.waitForFunction(() => document.querySelector('.reader-epub-view .epub-container')?.scrollTop > 100);
  console.log('PASS: PDF and EPUB bookmarks preserve resume; EPUB saves and reopens distinct percentages within one chapter.');


  await go('/read/'+id);await page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();
  await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();
  await go('/bookmarks');await page.goBack();
  await page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();
  await go('/read/bad');await page.getByRole('heading',{name:'Page unavailable'}).waitFor();assert(!state.requests.some(r=>r.target==='bad'));
  await go('/read/82000000-0000-4000-8000-000000000099');await page.getByRole('heading',{name:'Document unavailable'}).waitFor();
  await go('/read/'+denied);await page.getByRole('heading',{name:'Document access denied'}).waitFor();assert(!(await page.textContent('body')).includes('Private detail'));
  state.fail=true;await go('/read/'+id);await page.getByRole('heading',{name:'Could not open document'}).waitFor();state.fail=false;
  await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();
  console.log('PASS: reader deep links/reload, invalid identity, RLS-empty result, explicit denial and retry.');
  state.hold=true;await go('/read/'+hidden);await page.getByRole('heading',{name:'Loading document…'}).waitFor();
  await page.getByRole('button',{name:'Back to library',exact:true}).click();state.hold=false;
  for(const pending of state.pending.splice(0))await pending.route.fulfill({json:[{...doc,id:hidden,title:'Late private story'}]}).catch(()=>{});
  await page.getByText('Navigation story',{exact:true}).first().waitFor();assert.equal(new URL(page.url()).pathname,'/');assert(!(await page.textContent('body')).includes('Late private story'));
  console.log('PASS: leaving a pending document route prevents stale reader mounting.');
  await go('/read/'+hidden);await page.getByText('Account A private story',{exact:true}).first().waitFor();
  await page.evaluate(async()=>{const {supabase}=await import('/src/infrastructure/supabase/client.ts');await supabase.auth.signOut();});
  await page.getByPlaceholder('you@example.com').waitFor();assert.equal(new URL(page.url()).pathname,'/');
  await page.getByPlaceholder('you@example.com').fill('b@example.test');await page.getByPlaceholder('At least 6 characters').fill('qa-password');await page.locator('form button[type="submit"]').click();
  await page.getByRole('button',{name:'Account B',exact:true}).waitFor();assert.equal(new URL(page.url()).pathname,'/');
  await go('/read/'+hidden);await page.getByRole('heading',{name:'Document unavailable'}).waitFor();assert(!(await page.textContent('body')).includes('Account A private story'));
  await go('/read/' + pdfId + '/bookmark/' + pdfBookmarks[1].id);
  await page.getByText('This bookmark is unavailable.',{exact:true}).waitFor();
  await go('/bookmarks');
  await page.getByRole('heading',{name:'No bookmarks yet'}).waitFor();
  console.log('PASS: logout/account B clears reader intent and reauthorizes old links.');
  await page.evaluate(async()=>{const {supabase}=await import('/src/infrastructure/supabase/client.ts');await supabase.auth.signInWithPassword({email:'a@example.test',password:'qa-password'});});
  await page.getByRole('button',{name:'Account A',exact:true}).waitFor();await go('/read/'+hidden);
  await page.getByText('Account A private story',{exact:true}).first().waitFor();const before=state.requests.length;
  await page.evaluate(async()=>{const {supabase}=await import('/src/infrastructure/supabase/client.ts');await supabase.auth.signInWithPassword({email:'b@example.test',password:'qa-password'});});
  await page.getByRole('button',{name:'Account B',exact:true}).waitFor();assert.equal(new URL(page.url()).pathname,'/');
  assert(!state.requests.slice(before).some(r=>r.target===hidden&&r.account===b));
  assert(await page.evaluate(async account=>{const runtime=await import('/src/app/account-runtime.ts');return runtime.getAccountStore(account)===undefined&&runtime.cachedAccountStore(account)===undefined;},a));
  console.log('PASS: direct identity replacement never mounts the old reader for the new account.');
  await context.close();
  await freshBrowser();
  const signedOut=await pageFor(server,'/',null);await signedOut.go('/read/'+id);
  await signedOut.page.getByPlaceholder('you@example.com').waitFor();assert.equal(signedOut.state.requests.length,0);
  await signedOut.login('a@example.test');await signedOut.page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();
  assert.equal(new URL(signedOut.page.url()).pathname,'/read/'+id);
  console.log('PASS: signed-out deep link waits for sign-in and restores the requested document.');
  await signedOut.context.close();await server.close();
  await freshBrowser();
  // Repeat direct loading and OAuth destination handling with a real non-root Vite base.
  process.env.NODE_ENV='production';
  previewDirectory=mkdtempSync(join(tmpdir(),'lumiere-navigation-'));
  await build({base:'/shelf/',build:{outDir:previewDirectory,emptyOutDir:true}});
  const production=await preview({base:'/shelf/',build:{outDir:previewDirectory},preview:{host:'127.0.0.1',port:0}});
  server={httpServer:production.httpServer,close:()=>new Promise(resolve=>production.httpServer.close(resolve))};
  const nested=await pageFor(server,'/shelf/');
  await nested.go('/');
  const defaultCover = nested.page.locator('img[src^="/shelf/lumiere-book-cover.svg"]').first();
  await defaultCover.waitFor();
  await nested.page.waitForFunction(() =>
    Array.from(document.images).some(image =>
      image.src.includes('/shelf/lumiere-book-cover.svg') && image.naturalWidth > 0));
  await nested.go('/read/'+id);
  await nested.page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();
  await nested.page.reload({waitUntil:'domcontentloaded'});await nested.page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();
  await nested.page.evaluate(id=>sessionStorage.setItem('lumiere:oauth-return:/shelf/',JSON.stringify({path:'/shelf/read/'+id,createdAt:Date.now()})),id);
  await nested.go('/auth/callback');await nested.page.waitForURL('**/shelf/read/'+id);await nested.page.getByRole('button',{name:'Bookmarks',exact:true}).waitFor();
  assert.equal(await nested.page.evaluate(()=>sessionStorage.getItem('lumiere:oauth-return:/shelf/')),null);
  await nested.page.evaluate(()=>sessionStorage.setItem('lumiere:oauth-return:/shelf/',JSON.stringify({path:'https://evil.test',createdAt:Date.now()})));
  await nested.go('/auth/callback');await nested.page.waitForURL(nested.origin+'/shelf/');
  console.log('PASS: production-preview subdirectory deep links/reload and one-use safe OAuth return handling.');
  await nested.context.close();
  await freshBrowser();
  const failed=await pageFor(server,'/shelf/',null);await failed.go('/auth/callback?error=access_denied');
  await failed.page.getByRole('heading',{name:'Sign-in could not be completed'}).waitFor();
  await failed.page.getByRole('button',{name:'Return to sign in'}).click();await failed.page.getByPlaceholder('you@example.com').waitFor();
  // Capture outbound provider redirect without accessing Google or a signed-in browser.
  await failed.context.route(`${api}/auth/v1/authorize**`,route=>route.fulfill({contentType:'text/html',body:'OAuth redirect captured'}));
  await failed.page.getByRole('button',{name:'Continue with Google'}).click();await failed.page.waitForURL('**/auth/v1/authorize**');
  assert.equal(new URL(failed.page.url()).searchParams.get('redirect_to'),failed.origin+'/shelf/auth/callback');
  await failed.context.close();
  await freshBrowser();
  const startup = await pageFor(server, '/shelf/', null);
  const scripts = '**/shelf/assets/*.js';
  let releaseBundle;
  const bundleGate = new Promise(resolve => { releaseBundle = resolve; });
  await startup.page.route(scripts, async route => {
    await bundleGate;
    await route.abort();
  });
  await startup.page.goto(startup.origin + '/shelf/', { waitUntil: 'commit' });
  await startup.page.getByText('Opening your reading space', { exact: true }).waitFor();
  assert.equal(await startup.page.locator('#root[inert]').count(), 1);
  assert.equal(await startup.page.locator('select').count(), 0);
  const themeToggle = startup.page.getByRole('button', { name: 'Dark theme', exact: true });
  await themeToggle.click();
  assert.equal(await themeToggle.getAttribute('aria-pressed'), 'true');
  assert.equal(await startup.page.evaluate(() => localStorage.getItem('lumiere:app-theme')), 'dark');
  assert.equal(await startup.page.locator('.startup-logo .ink').first().evaluate(path => path.getAnimations()[0].effect.getKeyframes()[0].strokeDashoffset), '-1');
  releaseBundle();
  await startup.page.getByRole('button', { name: 'Reload page' }).waitFor();
  await startup.page.unroute(scripts);
  await startup.page.getByRole('button', { name: 'Reload page' }).click();
  await startup.page.getByPlaceholder('you@example.com').waitFor();
  await startup.page.locator('#startup-screen').waitFor({ state: 'detached' });
  assert.equal(await startup.page.locator('.theme-toggle').getAttribute('aria-pressed'), 'true');
  assert.equal(await startup.page.evaluate(() => getComputedStyle(document.querySelector('.auth-screen')).backgroundColor), 'rgb(10, 34, 24)');
  await startup.page.getByRole('button', { name: 'Dark theme', exact: true }).click();
  assert.equal(await startup.page.evaluate(() => document.documentElement.dataset.appTheme), 'light');
  assert.equal(await startup.page.locator('#startup-screen, #root[inert]').count(), 0);
  await startup.context.close();
  await freshBrowser();
  const noScriptContext = await browser.newContext({ javaScriptEnabled: false });
  const noScriptPage = await noScriptContext.newPage();
  await noScriptPage.goto(startup.origin + '/shelf/');
  await noScriptPage.locator('noscript p').waitFor();
  await noScriptContext.close();
  console.log('PASS: static loader paints before the bundle, recovers from a failed script, and explains disabled JavaScript.');
  assert.deepEqual(errors,[]);console.log('PASS: OAuth failure recovery and base-aware provider redirect; no browser exceptions.');
}

async function verifyImportControls({ page, go, state }) {
  await go('/admin/catalog/import-controls');
  await page.getByRole('heading', { name: 'Administrator access required' }).waitFor();
  state.catalogRole = 'catalog_moderator';
  await go('/admin/catalog/import-controls');
  await page.getByRole('heading', { name: 'Administrator access required' }).waitFor();

  state.catalogRole = 'admin';
  await go('/admin/catalog');
  await page.getByRole('link', { name: 'Import Controls', exact: true }).click();
  await page.locator('#root[inert]').waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1280, height: 900 });
  const current = page.getByRole('region', { name: 'Current policy' });
  const recent = page.getByRole('region', { name: 'Recent policy changes' });
  await current.waitFor();
  await current.getByRole('row', { name: /Download budget per account/ }).getByText('327,680', { exact: true }).first().waitFor();
  assert.ok((await current.boundingBox()).x < (await recent.boundingBox()).x);
  const open = page.getByRole('button', { name: 'Change policy', exact: true });
  const refresh = page.getByRole('button', { name: 'Refresh policy', exact: true });
  assert.ok((await open.boundingBox()).x < (await refresh.boundingBox()).x);
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Change policy' });
  await dialog.waitFor();
  const storage = dialog.getByLabel('Additional retained storage (KB)', { exact: true });
  assert.equal(await storage.inputValue(), '1048576');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await open.evaluate(element => element === document.activeElement), true);

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok((await current.boundingBox()).y < (await recent.boundingBox()).y);
  await open.click();
  const action = dialog.getByLabel('Action', { exact: true });
  const reason = dialog.getByLabel('Reason', { exact: true });
  const save = dialog.getByRole('button', { name: 'Save policy change' });
  await action.selectOption('pause');
  await reason.fill('Verify mobile pause');
  state.importPolicy.revision++;
  await save.click();
  await dialog.getByRole('alert').filter({ hasText: 'The policy changed. Refresh it before saving.' }).waitFor();
  await dialog.getByRole('button', { name: 'Refresh policy', exact: true }).click();
  await dialog.getByText('The policy changed. Refresh it before saving.', { exact: true }).waitFor({ state: 'hidden' });
  await action.selectOption('pause');
  await reason.fill('Verify mobile pause');
  await save.click();
  await dialog.waitFor({ state: 'hidden' });
  await current.getByText(/New downloads are paused/).waitFor();
  await recent.getByText('Verify mobile pause', { exact: true }).waitFor();
  await open.click();
  await action.selectOption('resume');
  await reason.fill('Verify mobile resume');
  await save.click();
  await dialog.waitFor({ state: 'hidden' });
  await current.getByText(/New downloads are allowed/).waitFor();
  await recent.getByText('Verify mobile resume', { exact: true }).waitFor();
  await open.click();
  await storage.fill('1048576.5');
  await reason.fill('Verify KB conversion');
  await save.click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(state.importPolicy.base.additional_storage_bytes, 1073742336);
  await current.getByRole('row', { name: /Additional retained storage/ }).getByText('1,048,576.5', { exact: true }).first().waitFor();
  console.log('PASS: Import Controls layout, modal focus, KB conversion, permissions, stale edits and audit history.');
}

let server;
let previewDirectory;
try{
  server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen();
  const fixture=await pageFor(server,'/');
  if (process.argv.includes('--import-controls')) {
    await verifyImportControls(fixture);
    assert.deepEqual(errors, []);
  } else if (process.argv.includes('--moderator-requests')) {
    await fixture.go('/admin/catalog');
    await verifyModeratorRequests(fixture);
    assert.deepEqual(errors, []);
  } else {
    await verifyNavigation(fixture);
  }
}catch(error){
  for(const context of browser.contexts())for(const page of context.pages())console.error('Navigation fixture failure:',new URL(page.url()).pathname,await page.locator('h1,h2').allTextContents().catch(()=>[]));
  throw error;
}finally{await browser.close();await server?.close();if(previewDirectory)rmSync(previewDirectory,{recursive:true,force:true});}

