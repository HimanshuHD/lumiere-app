# Catalog permissions

## Operations on staging

| Operation | Who may perform it | Enforcement point |
| --- | --- | --- |
| Browse or import an eligible feed edition | An admitted reader, including moderators and administrators, subject to the ordinary catalog rules | `opds-fetch` |
| Add or remove a personal catalog membership | The reader acting on their own collection | Catalog collection membership policies |
| Inspect the effects of global deletion | Administrator or a moderator with an active grant | `get_catalog_document_deletion_impact` checks the current administrator or moderator grant |
| Delete a canonical document | Administrator | The maintenance function checks the authenticated user. The deletion RPC also checks current administrator authority. |
| Count or retry pending catalog storage cleanup | Administrator | `pending_cleanup` and `retry_cleanup` in `admin-catalog-maintenance` check the user before service-role processing. Successful deletion can also initiate cleanup. |

The SQL helper reads the current account's trusted role from `auth.users.raw_app_meta_data`. The app reads `current_catalog_role()` after session changes and when a tab becomes visible. A continuously visible tab can retain its previous presentation until the next refresh. An access-management caller can invoke `refreshCatalogRole()` after a successful change to refresh its own session. Until the new RPC reaches the shared pilot, a missing-function response falls back to the existing `is_catalog_admin()` RPC. Failed reads use ordinary-user presentation. The backend must make a fresh authorization decision for each privileged request.

## Delegation for #39

The delegated capability is read-only inspection of deletion impact for a shared catalog edition. The RPC returns its title and distinct-user counts for bookmarks, progress and reading lists. It exposes no individual reader identities. Global deletion, storage cleanup, role changes and the availability changes specified in #37 remain administrator operations. Existing administrators retain their current access. Only the trusted operator procedure may confer administrator access.

An administrator calls `set_catalog_moderator_access` with the target UUID, desired state, expected revision (initially zero) and reason. Effective changes advance the revision and append an audit entry in the same transaction. A repeat of the current decision returns the current revision. A conflicting stale decision requires a refresh. Each new impact query checks the database grant. An in-flight read may finish against its existing snapshot.

## First backend acceptance case

In a disposable Supabase instance, use an ordinary account and an administrator. Confirm the ordinary account cannot inspect deletion impact. Grant that account the moderator capability and confirm the same operation succeeds for an eligible catalog edition. Revoke access, repeat the operation with the still-valid session and assert the backend denies it. Also assert that the moderator cannot delete the edition or retry storage cleanup while the grant is active. Check the resulting document and audit records after each operation.

## Bootstrap the first administrator

1. Use a trusted Supabase project operator account. Confirm the project reference and the target's Auth user UUID in Authentication → Users. Verify the identity with the intended administrator and confirm they can sign in. When pilot admission is enabled, confirm their separate pilot approval.
2. Record the operator, project, target UUID, previous role, reason and time in the restricted operator change record. The moderator audit table covers delegated grants. Operator changes use this separate record.
3. In the project SQL Editor, open the [operator statement](../scripts/operator/bootstrap-catalog-admin.sql), substitute the verified UUID, and execute it. Check that the returned row contains that UUID and the role `admin`. Zero rows means the UUID was absent or the metadata needs review. Investigate before retrying. The statement updates only the role key, preserving provider metadata.
4. Have the recipient return to the app tab or sign in again and visit `/admin/catalog`. Confirm the maintenance page opens and an ordinary pilot account still sees the access-required page. Record the outcome and time. Opening the page suffices for this check.

Use project operator access only in the trusted console. Keep database credentials and service-role keys out of browser code, VITE variables, screenshots and issue comments.

## Recover when no administrator can sign in

Recover access to the Supabase project through its organization owner if necessary. Identify an accessible, verified replacement account and follow the bootstrap steps above. Verify the replacement can sign in and open maintenance before retiring the old administrator. If the old account may be compromised, have the identity operator secure it and revoke its sessions as part of incident handling.

To retire the old administrator, verify their UUID separately, then run the following statement in the trusted SQL Editor. Check the returned UUID. Removing the administrator role restores the access permitted by any independent moderator grant. Review that grant with the recovered administrator and revoke it if required. Record both decisions.

```sql
UPDATE auth.users
SET raw_app_meta_data = raw_app_meta_data - 'role'
WHERE id = 'VERIFIED_OLD_ADMIN_UUID'::uuid
  AND raw_app_meta_data->>'role' = 'admin'
RETURNING id;
```

Rehearse first with synthetic accounts on disposable Supabase. Verify that the replacement retains its sign-in provider, can open maintenance, and the retired account loses maintenance access after the tab refresh. Keep shared pilot changes for an approved operator rollout.

GitHub Actions runs the browser rehearsal against disposable Supabase in the **Supabase migration and function tests** job. It uses synthetic email/password accounts. The test verifies real sign-in, replacement access in an existing session, retirement of the original administrator, and ordinary signup with a role in user-editable metadata. It dispatches the browser visibility event to exercise the tab-return handler. The hosted SQL rehearsal exercises the operator statements themselves.

## Shared backend rollout acceptance

1. Before release, record that an existing pilot administrator can open catalog maintenance and that an ordinary pilot account receives the access-required page. Use the same accounts after deployment.
2. Promote the accepted staging revision through the release workflow. **Deploy hosted Supabase** applies the pending migrations before deploying Edge Functions. The role migrations add the grant and audit storage and the current-role RPC. They leave existing administrator metadata intact.
3. After backend deployment succeeds, return to the open administrator tab and confirm catalog maintenance still opens. Sign in again and repeat. Confirm the ordinary pilot account still receives the access-required page and can open its library.
4. Record the release revision, deployment run, and account-level pass/fail outcomes in #39. Use the disposable CI run for the moderator grant, inspection, maintenance denial, and revocation evidence.

## Edition moderation

| State | Discover | Existing authorized access | Import |
| --- | --- | --- | --- |
| Active | Visible | Available | Eligible |
| Unlisted | Hidden | Available | Unavailable until restored |
| Blocked | Hidden | New content and file access denied | Unavailable, even after global deletion |

Administrators use **Unlist**, **Block**, and **Restore** in the edition row on **Catalog maintenance**. A restriction that survives global deletion stays in the listing as a retained restriction with a **Restore** action. Each effective change records the actor, previous and next states, reason, and time. State follows the canonical source edition and format. Explicit restoration returns the edition to Active, including restrictions kept after a global deletion. Deleting an active edition leaves it eligible for a future import.

Library memberships, bookmarks, Read Later entries and progress survive restriction. The reader sees a redacted summary for a blocked saved edition. Global deletion still removes the catalog row and its references and queues unshared paths for cleanup. Previously issued signed URLs can remain valid until expiration. Copies already downloaded and external publisher downloads are outside the app's control.

Use two reader accounts and an administrator in disposable Supabase. Save the same edition in both libraries, then unlist it and verify both readers can still open it. Block it, confirm new file access fails and the saved entries show as unavailable, then verify restoring it makes those entries readable again. Block it again and globally delete it. Confirm the same edition cannot be imported until the administrator restores its retained restriction. Verify another format stays available throughout.

## Import attribution

Catalog maintenance shows the original importing account's current display name and the import time for new shared editions. Reusing an existing canonical edition leaves its attribution intact. An earlier edition without an attribution record shows **Unknown importer**. The import publication function and the administrator-only attribution lookup ship with the database migration. Deploy the migration before updating the hosted import Edge Function.
