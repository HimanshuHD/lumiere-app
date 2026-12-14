# Deploying Lumiere to GitHub Pages

| Environment | Address | What it serves |
| --- | --- | --- |
| Production | [Live Lumiere](https://himanshuhd.github.io/lumiere-app/) | The last published release or hotfix |
| Staging | [Lumiere staging](https://himanshuhd.github.io/lumiere-app/staging/) | The last published staging merge |
| Preview | [Lumiere preview](https://himanshuhd.github.io/lumiere-app/preview/) | One developer-selected build, or an expiry notice after that verified change reaches staging |

## Promotion paths

```mermaid
flowchart TD
  A["Ready staging PR"] --> B["Validate and build preview"]
  B --> C["Deploy and review preview"]
  C --> D["Verify preview and merge"]
  D --> E["Publish staging"]
  S["Verified main sync merge"] --> E
```

```mermaid
flowchart TD
  A["Accepted staging"] --> B["Release PR"]
  C["Hotfix PR"] --> D["Deploy and verify preview"]
  B --> E["Production sign-off"]
  D --> E
  E --> F["Merge to main and publish"]
```

## Set up GitHub and Supabase

1. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. In **Settings → Environments → github-pages**, permit deployments from `main`. Configure GitHub rules so the Actions publisher can update `pages-prepared` and `pages-state`.
2. Set the public values under **Settings → Secrets and variables → Actions → Variables** and the deployment credentials under **Settings → Environments**.

   | Destination | Repository Actions variables | GitHub environment | Environment variable |
   | --- | --- | --- | --- |
   | Preview and Staging | `VITE_NONPROD_SUPABASE_URL`, `VITE_NONPROD_SUPABASE_ANON_KEY` | `supabase-nonprod` | `SUPABASE_PROJECT_REF=ookzxhtwkupdvrqnetvw` |
   | Production | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | `supabase-hosted` | `SUPABASE_PROJECT_REF=vcrbvopaxgfyhgfxrcpl` |

   Use the project's HTTPS origin and browser-safe publishable or anon key for the repository variables. Add `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` as environment secrets. Allow the deployment environments to run from `main`.
3. In the nonprod Supabase project, use `https://himanshuhd.github.io/lumiere-app/staging/` as the Auth site URL. Allow `https://himanshuhd.github.io/lumiere-app/staging/auth/callback/` and `https://himanshuhd.github.io/lumiere-app/preview/auth/callback/` as Auth redirect URLs. Configure the sign-in providers needed for testing. Google OAuth also requires registering `https://ookzxhtwkupdvrqnetvw.supabase.co/auth/v1/callback` with the Google OAuth client used by nonprod. Use dedicated test accounts and data.
4. Protect `staging` and `main` with PR requirements and up-to-date branches. Configure the exact required checks listed below.
5. The trusted publisher runs from `main`. Workflow changes take effect there after a release or hotfix merge. Initialize the nonprod database and functions with the manual deployment below before promoting frontend builds to it.

### Deploy hosted Supabase manually

Open **Actions → Deploy hosted Supabase → Run workflow**. Choose `main` under **Use workflow from**.

| Project choice | Deploy branch | Use |
| --- | --- | --- |
| `nonprod` | Defaults to `staging`. A repository branch can be entered for a targeted test. | Initialize the new backend or redeploy a selected branch's schema and functions. |
| `production` | `main` | Retry backend deployment for the current production revision. |

The workflow pins the branch commit, checks the configured project ref, and serializes deploys for that project. Check the run summary for the revision and project before using the hosted app. The manual run deploys migrations and functions without publishing Pages.

### Verify the cutover

1. After the workflow reaches `main`, run **Deploy hosted Supabase** with **Project** set to `nonprod` and **Deploy branch** set to `staging`. Confirm the project ref in the summary. Verify that migrations and function deployment succeed.
2. Promote a ready frontend-only PR to Preview. Confirm the hosted backend job is skipped and that the Network tab shows Auth and API requests going to `ookzxhtwkupdvrqnetvw.supabase.co`. Sign in with a nonprod test account. Verify the preview and confirm that staging also uses nonprod after the merge publishes.
3. For the next PR with backend changes, confirm the backend job succeeds before Preview publishes. Exercise the changed RPC or function in the hosted preview. After a verified merge, confirm the staging promotion deploys the same backend changes to nonprod before publishing. Check that production still makes requests to `vcrbvopaxgfyhgfxrcpl.supabase.co`.

## Required PR checks

| Required check | Staging | Main |
| --- | --- | --- |
| Application tests | Yes | Yes |
| Supabase migration and function tests | Yes | Yes |
| Prepare preview / Pages build and smoke test | Yes | |
| Pages build and smoke test | | Yes |
| Release branch eligibility | | Yes |
| Staging sign-off | Yes | |
| Production sign-off | | Yes |

For a release, review staging before opening the release PR. Opening it is the developer's handoff of the deployed staging revision. CI compares the proposed merge tree with that revision and reports **Production sign-off** on the release PR head after rechecking the tested head and main base. For a ready hotfix, run **Deploy → PR**, review the hosted preview, then run **Verify preview** from main. Verification reports the same status on the hotfix PR head after rechecking the reviewed head and main base. With this check required, an unreviewed hotfix waits for sign-off. Keep the existing PR checks and require branches to be up to date so a changed main base needs a fresh review.

Require **Production sign-off** from GitHub Actions in the main ruleset and keep the up-to-date branch requirement.

The staging preview job builds for `/lumiere-app/preview/` and saves the tested artifact for manual deployment. The standalone Pages check on main tests the production root at `/lumiere-app/`. **Prepare deployment / Pages build and smoke test** appears in a promotion when the workflow builds a deployment candidate for its target URL. **Validate deployment revision / …** reports promotion-time tests. Use the unprefixed PR checks and the staging preview check in the rulesets.

Require **Staging sign-off** from GitHub Actions in the staging ruleset. That status covers the reviewed merge revision or an eligible main sync.

## Documentation-only changes

Markdown changes under `docs/`, plus the root `README.md` and `CHANGELOG.md`, qualify when the entire change stays in those paths. Mixed changes and moves across that boundary follow normal validation. A lightweight check classifies the proposed merge. The trusted default-branch sign-off workflow then checks the live staging tip and proposed merge before recording the required status. For an open docs-only PR created before this receiver reaches `main`, rerun **Validate application** to send a fresh eligibility signal. Documentation-only PRs skip app tests, database tests, Pages builds, and manual preview. After merge, deployment is skipped when the deployed app files already match. A release can include documentation commits added after the staging deployment.

Title, description and checklist edits leave the existing CI results in place. GitHub may show a skipped **Handle pull request retargeting** entry. The observer publishes no required CI check.

When a ready PR is retargeted to `main` or `staging`, a read-only workflow signals the base change. The trusted default-branch observer checks the current pull request and its GitHub timeline before returning it to draft. It preserves a later ready-for-review action. Review the new base and mark the PR ready so GitHub runs validation for that destination. Follow its sign-off procedure before merging. You can also move the PR to draft before changing its base, which avoids the time between the edit and the observer running. If the observer fails, use that manual draft and ready sequence.

To verify the workflow, edit the description of a ready PR with passing checks and one with a failing build. The required check outcomes should stay the same. Then retarget a test PR, confirm it goes to draft, and mark it ready to confirm the new base receives fresh validation and the applicable sign-off.

Test automatic draft conversion after the updated observer reaches the default branch. Use a ready test PR and change only its base. The retarget job should succeed and the PR should show Draft. A feature or CI branch aimed at main can also show a failed release eligibility check. Return the draft to staging and mark it ready there. A new ready event runs PR checks. A previous staging sign-off applies to its exact proposed merge commit. If GitHub generates a different merge SHA, deploy and verify that candidate before merging. A clean main-to-staging sync uses automatic sign-off even when staging contains additional work.

## Open, preview, and verify a PR

1. Branch from `staging` and open a draft PR targeting `staging`. Drafts skip expensive jobs. A ready same-repository staging PR runs the application and disposable Supabase checks on GitHub's proposed merge commit. After both pass, the same run builds for `/lumiere-app/preview/`, smoke-tests the emitted site in Chromium, and uploads the result. A ready PR to `main` runs the release checks and a build for `/lumiere-app/`.
2. Go to **Actions → Promote Lumiere Pages → Run workflow**. Select `main` under **Use workflow from**, then choose **Deploy** and a source.

   | Source type | Enter | What it deploys |
   | --- | --- | --- |
   | PR | A number such as `83` | GitHub's current proposed merge for the ready PR. |
   | Branch | A branch name | The ready PR for the branch tip. |
   | SHA | A full 40-character SHA | The ready PR matching the current head or proposed merge SHA. |

3. The publisher can reuse an unexpired artifact for the exact proposed merge when the validation workflow files and public configuration match. Otherwise it runs its own validation and Pages build for that pinned merge. The publisher rechecks the selected source before replacing the preview.
4. Open the **Preview published** link in the summary and review the app. Run the workflow again with **Verify preview** using the active preview’s PR number, PR source branch, or full head or build SHA. Verification checks that this is the active preview and, for PR previews, that the PR head and tested PR base are current. The verification run records **Preview verified** on the PR head and ties the sign-off to the active preview deployment. For an eligible staging PR, verification also posts **Staging sign-off** on the reviewed test merge commit. Deploy and recheck whenever the head or base changes.

### Preview the catalog egress integration

1. In Render, deploy the reviewed revision of the catalog egress service and wait for it to report Live. The service uses its existing `CATALOG_EGRESS_TOKEN`. Verify `/healthz` and confirm an unauthenticated `POST /v1/fetch` returns 401.
2. Before deploying the Edge Function, set `CATALOG_EGRESS_URL` in the Supabase nonprod Edge Function secrets to the Render HTTPS origin, with no path. Keep the same `CATALOG_EGRESS_TOKEN` in both services. Preview and staging share the nonprod Supabase project.
3. Use the Preview promotion for the ready PR. It deploys the proposed merge’s Edge Functions to nonprod before publishing Pages. Browse an OPDS or RSS feed, then import and open a supported book. In the Render logs, match `[catalog-egress] publisher response` entries of kind `feed` and `book` to the actions you took. Repeat after the service has been idle. If Render misses the response deadline, confirm browsing and a fresh book import still work and look for `[opds-fetch] Render unavailable; using pinned catalog fallback` in Supabase Edge Function logs. The fallback opens connections to validated public IP addresses and uses the publisher hostname for TLS. A download interrupted after it starts can be retried from the app.
4. Keep the production rollout separate from the nonprod trial. Record the chosen production endpoint and its credentials in production configuration when that rollout is approved. To restore the previous nonprod backend during review, deploy `staging` with **Deploy hosted Supabase** and confirm the existing catalog flow.

### Sync main into staging

Use a same-repository `sync/*` branch with a ready PR to `staging`. The trusted sync workflow checks that the PR head includes current `main` and compares GitHub’s proposed merge tree with a clean merge of current `main` into current `staging`. It posts **Staging sign-off** as **Main sync verified** when the trees match, including changes unique to staging. Additional edits or a merge that requires conflict resolution use the normal preview review. The regular staging CI checks and up-to-date requirement apply to both paths.

A `sync/*` merge preserves the active preview during staging publication.

## Promote to staging and production

- **Staging.** Merge a verified PR to `staging`. **Queue merged Pages change** signals the trusted publisher, which reuses matching application and database validation when eligible, otherwise runs fresh validation, and builds the resulting staging commit for `/lumiere-app/staging/`. The publisher records staging and expires the matching verified preview on ordinary staging merges in the same Pages publication. The preview address then shows a static Lumiere notice with links to staging, production, and the PR and referenced issues when available. Issue #84 is the fallback reference for a change without an issue link in the PR body. An unrelated preview stays available. The next preview deploy replaces the notice.
- **Production.** After accepting staging, branch `release/*` from the deployed staging revision and open a ready PR to `main`. The release contents must match deployed staging. For an urgent change, branch `hotfix/*` from `main`, validate and preview it, then bring the merged fix back into staging. An eligible merge to `main` builds for `/lumiere-app/`. If migration SQL, Edge Function inputs, or `supabase/config.toml` changed since the deployed backend baseline, the hosted job applies migrations and deploys functions before Pages publishes.
- **Nonprod backend.** Preview compares the PR's tested merge with its base. Staging compares the merged revision with the last published staging revision, or the merge's first parent on its first deployment. Changes to migration SQL, Edge Function inputs or `supabase/config.toml` trigger a deployment to nonprod before Pages publishes. Frontend-only promotions skip that job. CI still validates SQL and functions on disposable Supabase.
- **Shared Preview and Staging project.** Preview can change the backend that staging uses before merge. Keep migrations and function changes compatible with the currently published staging app. Preview one backend-changing PR at a time. A preview or manual deploy that adds a migration outside the staging history can require migration-history reconciliation before a different branch can deploy. Pages rollbacks restore frontend snapshots and leave hosted migrations and functions at their deployed revision.

## Reuse pre-deployment tests

Promotion can reuse successful application and disposable Supabase tests when Actions evidence identifies the tested revision, run attempt, and deployment configuration. The tested proposed merge must match the final merge tree and the PR head and base, and validation workflow versions must match the trusted publisher.

Feature PRs into staging and hotfixes into main look for evidence tied to the verified preview. Clean staging syncs use their PR evidence and automatic **Main sync verified** sign-off. Release promotions use the release PR evidence. If the evidence is missing, expired or mismatched, promotion reruns both suites. The staging or production Pages build and smoke test still run for the destination, and hosted migrations and functions keep their existing deployment gates. To confirm reuse after merge, open **Summarize promotion** and follow the linked validation run. Check that its application and Supabase jobs both passed, then confirm the promotion skipped **Validate deployment revision** and passed its destination Pages build, smoke test and publication. A conflict-resolved `sync/*` PR that needed manual preview review can run fresh tests because its staging sign-off differs from **Main sync verified**.

## Read the Actions results

PR jobs report the checked source, application checks, database checks, and Pages smoke test. Promotion runs report the published environment and link, built revision, source commit for sign-off, retained environments, and any preview expiry. **Summarize promotion** lists which jobs succeeded, failed, skipped, or reused an earlier run. Successful hotfix verification links to both the reviewed preview and the current production app. Review the candidate at the preview URL before sign-off. A failed job's logs and any browser failure artifact have the step-level diagnostics.

## Recover or roll back

Promotions share a queue. GitHub Pages publishes one combined site, so the publisher loads the last successful `pages-state` snapshot, checks the retained build digests, and assembles all the paths. It pushes the proposed snapshot to `pages-prepared`, publishes Pages, then updates `pages-state`. The live `lumiere-deployment.json` marker lets the next run recover if publishing succeeded before the state update. If Pages accepts a deployment and then reports `deployment_failed`, the publisher checks the live snapshot and current candidate before making one retry. If the prepared snapshot is already live, it records that publication directly. An ambiguous creation response, a timeout, or a permissions or content error requires inspecting the logged deployment and request IDs before another run. For a superseded merge, use the newer promotion. For a failed preview whose source changed, start a fresh manual run.

### Recover a missing staging promotion

Check **Queue merged Pages change** for the merged PR first. If it ran, inspect the matching **Promote Lumiere Pages** run and retry the failed job after checking that its merge is still current. If the queue has no run, compare the staging entry in the `pages-state` manifest with the current `staging` tip. Save the PR number, merge SHA, and merge time for investigation.

If publication is behind and there is no run to retry, let the next eligible PR merge to `staging` through the normal checks. The publisher builds that new staging tip, including the earlier merge. A documentation-only follow-up also qualifies for publication when the deployed snapshot is missing earlier non-documentation changes. Verify that the staging manifest records the follow-up merge SHA before preparing a production release.

To roll back one frontend environment, choose **Rollback preview**, **Rollback staging**, or **Rollback production**, select **SHA**, and enter the full commit from `pages-state` history containing the intended build. The publisher restores only that path. A preview restored from history needs fresh sign-off. Review compatibility with the currently deployed database and functions before a production rollback. SQL, Storage and Edge Function recovery are tracked in [#81](https://github.com/HimanshuHD/lumiere-app/issues/81).
