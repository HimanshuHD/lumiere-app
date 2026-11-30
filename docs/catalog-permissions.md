# Catalog permissions

## Operations on staging

| Operation | Who may perform it | Enforcement point |
| --- | --- | --- |
| Browse or import an eligible feed edition | An admitted reader, including moderators and administrators, subject to the ordinary catalog rules | `opds-fetch` |
| Add or remove a personal catalog membership | The reader acting on their own collection | Catalog collection membership policies |
| Inspect the effects of global deletion | Administrator | `get_catalog_document_deletion_impact` checks `is_catalog_admin()` |
| Delete a canonical document | Administrator | The maintenance function checks the authenticated user. The deletion RPC also checks current administrator authority. |
| Count or retry pending catalog storage cleanup | Administrator | `pending_cleanup` and `retry_cleanup` in `admin-catalog-maintenance` check the user before service-role processing. Successful deletion can also initiate cleanup. |

The SQL helper reads the current account's trusted role from `auth.users.raw_app_meta_data`. The UI helper in `src/lib/catalogAdminAccess.ts` controls presentation. A signed-in session can display stale controls after revocation. The backend must make a fresh authorization decision for each privileged request.

## Delegation for #39

The first proposed moderator capability is read-only inspection of deletion impact. Granting this capability requires a dedicated backend check and a review of the fields returned by the RPC. Global deletion, storage cleanup, role changes and the availability changes specified in #37 remain administrator operations. Existing administrators retain their current access. Only the trusted operator procedure may confer administrator access.

## First backend acceptance case

In a disposable Supabase instance, use an ordinary account and an administrator. Confirm the ordinary account cannot inspect deletion impact. Grant that account the moderator capability and confirm the same operation succeeds for an eligible catalog edition. Revoke access, repeat the operation with the still-valid session and assert the backend denies it. Also assert that the moderator cannot delete the edition or retry storage cleanup while the grant is active. Check the resulting document and audit records after each operation.
