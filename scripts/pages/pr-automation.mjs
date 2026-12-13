import { isDocumentation } from './docs-only.mjs';

// workflow_run metadata is supplied by GitHub. Treat it as a pointer, then read the live PR.
export function pullRequestFromRun(run, repositoryId, path) {
  if (run?.event !== 'pull_request' || run.conclusion !== 'success' || run.path !== path ||
      run.repository?.id !== repositoryId || run.pull_requests?.length !== 1) return null;

  const [request] = run.pull_requests;
  if (!Number.isSafeInteger(request.number) || request.number < 1 ||
      request.base?.repo?.id !== repositoryId ||
      !Number.isSafeInteger(request.head?.repo?.id) ||
      request.head.repo.id !== run.head_repository?.id ||
      !/^[0-9a-f]{40}$/.test(run.head_sha) || request.head.sha !== run.head_sha) return null;

  return request;
}

export function matchesReadyRequest(pr, request) {
  return pr.state === 'open' && !pr.draft &&
    pr.number === request.number &&
    pr.base.ref === request.base.ref && pr.base.repo?.id === request.base.repo.id &&
    pr.head.sha === request.head.sha && pr.head.repo?.id === request.head.repo.id;
}

export function latestUnreviewedRetarget(pr, request, runCreatedAt) {
  const event = pr?.timelineItems?.nodes?.at(-1);
  if (pr?.state !== 'OPEN' || pr.isDraft || pr.baseRefName !== request.base.ref ||
      pr.headRefOid !== request.head.sha || event?.__typename !== 'BaseRefChangedEvent' ||
      event.currentRefName !== pr.baseRefName || event.previousRefName === pr.baseRefName) return null;

  const changed = Date.parse(event.createdAt);
  const signaled = Date.parse(runCreatedAt);
  // An old signal cannot act on a retarget that happened after this run was created.
  return changed <= signaled && typeof event.id === 'string' ? event.id : null;
}


export function isDocsOnlyComparison(files) {
  // The compare API caps its file list at 300, so a capped result cannot grant an exemption.
  return files.length > 0 && files.length < 300 && files.every(file =>
    isDocumentation(file.filename) && (!file.previous_filename || isDocumentation(file.previous_filename)));
}
