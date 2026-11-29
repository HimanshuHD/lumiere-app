const validator = '.github/workflows/validate.yml';
const evidence = '.github/workflows/validation-evidence.yml';
const publisher = '.github/workflows/promote-pages.yml';
const resolver = 'scripts/pages/source.mjs';
const reuseRules = 'scripts/pages/validation-reuse.mjs';
const isSha = value => /^[0-9a-f]{40}$/.test(value ?? '');

export async function findPromotionValidation({ api, trustedBlob, config, repo, pr, mergedSha, mergedBase }) {
  const merged = await api('git/commits/' + mergedSha);
  const sameTree = candidate => candidate.tree?.sha === merged.tree.sha &&
    candidate.parents.length === 2 && candidate.parents[0].sha === mergedBase &&
    candidate.parents[1].sha === pr.head.sha;
  const sameBlob = async (path, revision) =>
    (await api(`contents/${path}?ref=${revision}`)).sha === trustedBlob(path);

  async function hasTrustedStatus(sha, context, description) {
    // Individual statuses include the creator and are returned newest first.
    const statuses = await api('commits/' + sha + '/statuses?per_page=100');
    const latest = statuses.find(status => status.context === context);
    return latest?.state === 'success' && latest.creator?.login === 'github-actions[bot]' &&
      latest.description === description;
  }

  async function testedRevisions(run, pullNumber, called) {
    if (run.status !== 'completed' || run.conclusion !== 'success' ||
        run.repository?.full_name !== repo || run.head_repository?.full_name !== repo) return [];
    const prefix = `lumiere-validation-${run.run_attempt}-${pullNumber}-${config}-`;
    const { artifacts } = await api(`actions/runs/${run.id}/artifacts?per_page=100`);
    const revisions = artifacts.filter(artifact => !artifact.expired && artifact.name.startsWith(prefix))
      .map(artifact => artifact.name.slice(prefix.length)).filter(isSha);
    if (revisions.length !== 1) return [];
    const { jobs } = await api(`actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`);
    const jobPrefix = called ? 'Validate deployment revision / ' : '';
    return ['Application tests', 'Supabase migration and function tests', 'Validation evidence / Record successful validation']
      .every(name => jobs.some(job => job.name === jobPrefix + name && job.conclusion === 'success'))
      ? revisions : [];
  }

  const sync = pr.base.ref === 'staging' && pr.head.ref.startsWith('sync/');
  const release = pr.base.ref === 'main' && pr.head.ref.startsWith('release/');
  let preview;
  if (!sync && !release) {
    const file = await api('contents/manifest.json?ref=pages-state');
    ({ preview } = JSON.parse(Buffer.from(file.content, 'base64').toString()));
    if (!preview || preview.status === 'expired' || preview.pr !== pr.number ||
        preview.head !== pr.head.sha || preview.base !== mergedBase || !isSha(preview.sha) ||
        !/^[1-9]\d*$/.test(String(preview.run))) return '';
    const candidate = await api('git/commits/' + preview.sha);
    if (!sameTree(candidate)) return '';
    if (!await hasTrustedStatus(pr.head.sha, 'Preview verified', `Verified preview run ${preview.run}`)) return '';

    const run = await api('actions/runs/' + preview.run);
    if (run.path === publisher && run.event === 'workflow_dispatch' && run.head_branch === 'main' &&
        isSha(run.head_sha) && (await Promise.all([validator, evidence, publisher, resolver, reuseRules]
          .map(path => sameBlob(path, run.head_sha)))).every(Boolean)) {
      if ((await testedRevisions(run, 0, true)).includes(preview.sha)) return run.id;
    }
  }

  const { workflow_runs: runs } = await api(
    `actions/workflows/validate.yml/runs?event=pull_request&status=success&head_sha=${pr.head.sha}&per_page=20`
  );
  for (const run of runs) {
    if (run.path !== validator || run.event !== 'pull_request' || run.head_sha !== pr.head.sha ||
        run.head_branch !== pr.head.ref) continue;
    const revisions = await testedRevisions(run, pr.number, false);
    if (!revisions.length) continue;
    const detail = await api('actions/runs/' + run.id);
    if (detail.run_attempt !== run.run_attempt || detail.conclusion !== 'success') continue;
    for (const revision of revisions) {
      if (preview && revision !== preview.sha) continue;
      // GitHub supplies the resolved reusable-workflow ref independently of the artifact.
      if (!detail.referenced_workflows?.some(workflow => workflow.sha === revision &&
          workflow.ref === `refs/pull/${pr.number}/merge` &&
          workflow.path === `${repo}/${evidence}@${revision}`)) continue;
      const candidate = await api('git/commits/' + revision);
      if (!sameTree(candidate) || !(await Promise.all([validator, evidence]
        .map(path => sameBlob(path, revision)))).every(Boolean)) continue;
      if (sync) {
        if (!await hasTrustedStatus(revision, 'Staging sign-off', 'Main sync verified')) continue;
      }
      return run.id;
    }
  }
  return '';
}
