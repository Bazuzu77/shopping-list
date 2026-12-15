# Two-iPhone Purchase Sync Implementation Plan

**Goal** — Prove that two test household members can purchase and undo offline, retry safely, and converge after reconnecting.

**Architecture** — The Go API serializes accepted purchase mutations per household in PostgreSQL. Each iPhone stores pending operations in its SQLite outbox and applies the server's ordered household change feed.

- [x] Apply and verify the initial PostgreSQL migration. Operation receipts identify retries, purchases retain their original identity after undo, and feed rows use a transactional household sequence.
- [x] Implement the Go transaction and wire it to the operation upload and change feed endpoints. Resolve the test member and household grant from credentials before checking receipts. Commit the receipt, purchase or undo, and change together before replying.
- [x] Test two distinct purchases, duplicate requests, changed payload on reused IDs, an undo arriving before its purchase, a lost reply after commit, and isolation between households against PostgreSQL.
- [ ] Connect the SQLite outbox and optimistic purchase projection to the API. Preserve the pending undo across app restart and apply the feed and cursor atomically.
- [ ] Run the end-to-end acceptance scenario on two physical iPhones using the [decision log](../../decisions/remaining-decisions.md#first-backend-milestone--two-phone-sync).
