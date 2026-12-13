# Catalog import budgets

The following defaults are a starting policy for nonproduction verification and production capacity review.

| Control | Default |
| --- | --- |
| Successful publications per account | 10 per rolling 24 hours |
| Active new publications | 1 per account, 3 across the deployment, 1 per edition |
| Import attempts | 20 per account and 120 across the deployment per rolling 5 minutes |
| Book download budget | 320 MiB per account and 2 GiB across the deployment per rolling 24 hours |
| Additional retained catalog storage | 1 GiB across the deployment |
| Per-file and publisher handoff caps | 30 MiB for the book and 64 KiB for the handoff |
| Reservation and cleanup grace | 15-minute lease with no renewal, plus 5 minutes before cleanup eligibility |
| Pause | Off |

The verified caller uses an attempt before fetching the bounded catalog feed. A verified existing edition uses that attempt and the shared-book membership check. It uses no new publication allowance or file transfer reservation. Reading existing files and browsing catalogs keep their current controls. Budget enforcement does not depend on a client-supplied account ID or an IP address.

The first reservation for a new edition owns the download and its cost. Independent requests wait and may reuse the eventual shared edition. The allowance is charged at committed canonical publication, including a verified legacy restoration. Membership failure or a lost response does not reverse a committed publication. A retry in the catalog workspace carries the same operation ID for the same account and selection, and the canonical edition identity also protects retries after a reload.

- The Postgres clock controls the rolling windows. A failed download releases its active slot when reported and retains its observed bytes for 24 hours. Accounting counts application-read file and handoff chunks, including a chunk that triggers a streamed limit. Feed payloads are bounded separately by the attempt limiter. Transfer overhead and bodies rejected before they are read are outside this counter.
- A worker that disappears holds capacity until lease expiry. Missing byte measurements count at the reserved maximum for 24 hours from expiry. Reservations may shrink the allowance for the next download. The cap is enforced as the body is read.
- The storage intent is written before upload. The maintenance reconciliation queue waits until the grace period ends. While the object exists or a document still references it, its bytes stay charged. The next eligible reservation reconciles storage charges once both are absent. Online attempts are pruned after five minutes. Reservation rows without a storage charge are eligible for pruning after their accounting window. Published editions with retained files keep their storage ledger rows.
- The storage cap covers additional files tracked since this migration. Existing documents, memberships and storage paths stay in place. Review existing `documents` bucket usage and leave headroom for existing files and other users of the bucket before approving production policy.
- An unavailable attempt or reservation store rejects new work before the corresponding upstream operation. Eligible shared editions remain available during a pause. In-flight reservations can finish within their lease.

## Admin Import Controls

Open **Admin → Catalog → Import Controls** in the target environment. Check the base and effective policy on the left and recent changes on the right. Open **Change policy** in the header to edit. The table, editor, and audit history display size limits in KB, using 1,024 bytes per KB. Use **Pause new downloads** and **Resume new downloads** for the persistent pause. Each change requires a reason and records the administrator, time, and before/after settings. If another administrator saved first, refresh the policy and review the current values before retrying.

A temporary override replaces only the specified numeric limits for 1 to 10,080 minutes. For example, enter only a publication allowance of one and use a short expiry for nonprod acceptance. The database clock restores the base values automatically at expiry. **End override** restores the base values early. Both paths preserve existing usage. Use the authorized Supabase SQL Editor for aggregate counters via `catalog_moderation.import_budget_usage`. Edge Function logs group quota rejections by `catalog_import_rejected` and error code.

The Import Books menu's Online Library option and the Online Library dialog show the signed-in account's successful imports, configured allowance, and remaining count for the rolling 24-hour window. This count updates on open and after an import attempt settles. At zero remaining, both surfaces show a countdown until enough successful imports leave the rolling window to free a slot. The view refreshes automatically when that countdown ends. At zero remaining, Add to Library is disabled for new editions until the server confirms an available slot. Already-shared editions use Save to Library, and publisher download links remain available.

## Rollout and disposable acceptance

Deploy the Supabase migrations and functions to nonprod before promoting the Pages preview. Preview and staging share this project. In a quiet test window, set a temporary successful-import allowance of one in Import Controls, and use a test account with no successful catalog publications in the past 24 hours.

1. Open **Import Books → Online Library** and compare the count in the menu and catalog dialog. Import one previously unseen edition. On reopening the catalog, both views should show one imported, zero remaining, and the countdown.
2. Find another previously unseen edition. **Add to Library** should be disabled and the publisher download link should remain available. For an eligible shared edition, **Save to Library** should still add it without increasing the publication count.
3. End the override or let it expire and check that new imports become available when the account has a free slot. Use disposable tests to verify automatic recovery at countdown expiry, API rejection paths, forced failures, and concurrent reservations.

Review production capacity and confirm the rollout policy before production deployment.
