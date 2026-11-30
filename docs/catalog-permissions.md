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
