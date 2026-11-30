# Keep local work private when account access changes

**Goal:** implement the access checks needed by issue #6 without requiring a hosted service or pretending test accounts are real sign-in.

**Authorization:** the user asked to continue implementation after merging #35. This is a bounded first part of #6; it does not complete #5 or #6 or authorize paid services.

**Execution status:** foundation implemented; 55 tests and TypeScript checks pass. Initial tests failed before the corresponding implementations. A fresh review found stale sign-out, overlapping fixture opens and store-binding issues; each was reproduced and fixed. Database cleanup also waits for in-flight operations. See [verified scope and remaining integration](../../development/account-access.md).

**Approach:** retain the approved hosted-identity direction. Keep the local access policy independent of the provider, then wrap the existing SQLite store with it. Supabase remains a candidate until account-security flows and service setup are validated. Writing credential verification ourselves is excluded by the existing design.

## What this step delivers

1. A previously verified account may use its local data when its sign-in expires offline. Sharing requires a fresh successful access check.
2. Explicit sign-out asks for confirmation when changes are pending. Confirming immediately hides local access without deleting saved work.
3. Revocation blocks local access. A different account cannot reuse an old access handle, even if it uses the same email address.
4. A delayed sign-in check or database read cannot reopen an account after sign-out or account switching.
5. The development fixture uses the guarded store, so this boundary is exercised by the existing shopping screen.

## Implementation and checks

| Step | Files | Verification |
| --- | --- | --- |
| Access lifecycle | `apps/mobile/src/auth/account-access.ts`, `.test.ts` | Offline expiry, confirmation, revocation, identity changes, stale and out-of-order refresh results |
| Guard stored data | `apps/mobile/src/auth/guarded-store.ts`, `.test.ts`; `src/dev/fixture.ts` | Reads/writes/settings blocked after sign-out; late results rejected; saved work retained; closed handles remain closed |
| Handoff | `docs/development/account-access.md`; iPhone quickstart | Plain-language scope, integration requirements, tests and unresolved service setup |

Use tests that fail first, then implement and run all tests and TypeScript checks. Review the final patch before a draft PR. No merge without instruction.

## Technical boundaries

Account identity is `(issuer, subject, accountId)`, not an email. These values must come from a trusted provider/backend adapter in future production integration. This module does not verify credentials or grant household membership. Its state is in memory; protected session persistence, a durable signed-out marker, encrypted shopping data, real sign-in UI and backend revocation remain later work within #6. Production routes remain disabled.

The guard checks access before and after async calls. An already-started write may finish during sign-out; its saved work remains private, while its result is withheld from the old screen. Each store handle is bound to one access generation. Explicit sign-in, sign-out and revocation invalidate old generations. Offline/expired renewal keeps local access but blocks sharing. Concurrent renewal responses use a monotonically increasing request number so only the latest can change state.

**Review focus:** a failed network request must not look like revocation; a stale success must not undo sign-out; mutable caller objects must not alter identity; a closed handle must never reopen when the same account signs in again; caller-supplied email must not choose a database.

Requirements: [account rules](../../specs/product-behavior.md#8-accounts-households-and-onboarding), [identity design](../../architecture/sync-data-design.md).
