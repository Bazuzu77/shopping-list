# Account access: first implementation step

The app now has a shared rule for whether an account may read saved shopping data. The development fixture uses this rule around its SQLite store.

| Situation | Result |
| --- | --- |
| A previously verified account has expired sign-in | Its local list remains usable; sharing is blocked until access is checked |
| A sign-in check cannot reach the service | Local work stays available; no assumption of successful renewal |
| Sign-out with pending work | The caller gets a confirmation-required result |
| Confirmed sign-out | Old handles lose access; saved work is retained |
| The service reports revocation | Local access is blocked |
| Another account signs in | Handles from the previous account remain invalid |
| An old network response arrives late | It cannot undo sign-out or overwrite a newer access decision |
| A database read completes after sign-out | Its result is withheld from the old caller |

An already-started save can still finish in SQLite. Its result is withheld after sign-out, and its pending change remains saved. The guard cannot cancel a transaction that has already started.

## What is verified

On 30 November 2026, all **55 tests** and TypeScript checks passed. Tests include real host SQLite preservation through sign-out, account isolation, expired access, revocation, changing identities, out-of-order renewal and late database results. These new access checks have not yet been rerun on an iPhone or Android device.

Review added regressions for a stale sign-out confirmation, overlapping fixture-account opens, and mismatched database ownership. Sign-out is bound to the original account handle; an old confirmation cannot sign out a newer account. Store ownership is checked before access to preferences or sequences. Closing a store blocks new calls immediately and waits for ongoing operations before closing SQLite.

The previous [Android baseline](offline-core.md) remains useful evidence for the underlying storage and shopping screen.

## What is still needed

This is **part of issue #6**, not completed sign-in. There is no new login screen or live identity service. The development screen still uses clearly marked test accounts. Production routes remain disabled.

- Select and validate the hosted sign-in provider under #5.
- Supply verified identity and application-account mapping to the access layer. Never use an email address as a database identity.
- Persist session information securely, including an explicit signed-out marker. `restore()` accepts only trusted protected metadata; the module itself stores nothing across launches.
- Finish protected/encrypted shopping storage and session revocation checks on the Go server.
- Check household membership independently before any shared operation. Passing the account gate alone does not authorize a household.
- Add the sign-out confirmation UI and wire provider events into the policy.

The guard is a client access boundary, not credential verification or a substitute for server authorization. Existing SQLite metadata and fixture data are not newly encrypted by this change.

Implementation: `src/auth/account-access.ts` owns session generations and renewal ordering; `src/auth/guarded-store.ts` checks access around reads, writes and preferences. The native database is still opened by the account-specific storage code. The raw store must remain private to that integration.
