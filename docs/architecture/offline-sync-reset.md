# Offline sync after feed compaction

[Issue #8](https://github.com/Bazuzu77/shopping-list/issues/8) · [Approved household behavior](sync-data-design.md)

## Worked exchange

Alice buys one carton of milk offline. Her phone saves purchase P and its outbox operation in one SQLite transaction. The server commits P, but Alice loses the response. Bob subsequently undoes P. By the time Alice reconnects, her download cursor C is older than the retained feed. The correct result is one recorded purchase, one effective undo and zero cartons bought. Losing the response and expiring the cursor must never turn this into a second purchase.

The examples abbreviate UUIDs as letters. The purchase upload and ordinary download formats come from the Go API. Migration 0003 and the mobile purchase recovery path implement expiry detection and snapshot paging for the purchase ledger.

1. With an active session, Alice retries POST to the household's `sync/operations` endpoint with the original body. The server checks her current device and grant before comparing the saved request and returning its original result. It adds no event. A retry of a partially committed batch uses the same IDs for every operation.
2. Alice requests `GET sync/changes?cursor=C`. For a known expired cursor belonging to her grant, return HTTP 410 with `{"error":"snapshot_required"}`. An invalid or foreign cursor gets HTTP 400 invalid_cursor. Revoked household access gets HTTP 403 household_access_denied, including during snapshot paging.
3. Alice requests `GET sync/snapshot`. The first page pins a consistent household head H and returns HTTP 200 with the envelope below. Each record contains its type, stable ID and authoritative state as of H. Stage pages separately from the live database. Continue with `GET sync/snapshot?token=T&page=N`, passing the opaque next_page value as N. Bind tokens to the account, device, grant and pinned head. A repeated page request returns the same records. An expired token returns HTTP 410 snapshot_required and the client restarts staging.
4. Only the final page has a null next_page. In one local transaction install the staged state (including P and its undo), reconcile terminal receipts, preserve the account-scoped outbox, rebuild the optimistic view and save H. A crash before commit leaves the old view and outbox intact. A crash after commit resumes from H.
5. Call `GET sync/changes?cursor=H`. A purchase committed while the snapshot was downloading appears here exactly once in the local projection, even if the page is fetched twice. Apply each page and its cursor atomically. An upload acknowledgment alone never advances the download cursor.

Purchase retry body:

```json
{"operations":[{"membership_grant_id":"G","operation_id":"P","kind":"purchase.record","purchase_id":"P","payload":{"demand_id":"D","quantity_milli":1000,"product_name":"Milk","unit_is_count":true}}]}
```

Snapshot envelope (illustrative empty final page):

```json
{"token":"T","head_cursor":"H","records":[],"next_page":null}
```

Ordinary download envelope after catching up:

```json
{"changes":[],"cursor":"H","has_more":false}
```

## What must survive compaction

| Durable information | Outcome for a returning phone |
| --- | --- |
| Operation identity, canonical request comparison and final outcome scoped to actor, device and grant | An identical retry replays its receipt. A changed payload under P is rejected. An undo received before P returns dependency_pending with P in missing_ids and gets no terminal receipt. |
| Household head, cursor ownership and expiry information | Distinguish an expired checkpoint from a foreign one. Issue a valid resume cursor at the pinned head, including for an empty household. |
| Entity generation, aliases, completion and permanent purge markers | A stale addition cannot recreate a purged generation or silently join an unrelated shopping cycle. Retain the minimum identifier needed for suppression after erasure. |
| Field heads, ancestry or equivalent causal summaries, common-base values, candidate values and resolution coverage | Distinguish a stale retry from a new concurrent candidate even after its original event leaves the feed. Keep referenced bases addressable for arbitrarily old authorized edits. |
| Immutable purchase and undo facts, original units, visibility overrides, active name claims | Rebuild current totals, visible rows and pending choices without replaying expired events. |
| Grant generation and revocation | A later invitation creates a new grant. Old queued work cannot be uploaded under it. |

Pending outbox rows retain original IDs, bases and dependencies across reset. Replay an ambiguous write unchanged to recover its receipt. If a target was permanently purged, discard the affected intent with the approved notice. Keep unresolved dependencies visible. Never reconstruct erased personal data from a receipt or a staged snapshot.

## Conformance examples

| Case | Input | Expected result after convergence |
| --- | --- | --- |
| D1 | Offline addition refers to yesterday's milk while today's milk has a new generation | Preserve both candidates and offer merge into current need or keep separate. |
| D2 | Concurrent purchase rescues a deleted row, then the purchase is undone | Undo removes its quantity contribution. The row stays visible. |
| D3 | Two custom units have similar names | Combine only after explicit same-measure and same-scale confirmation. Block kg versus g. |
| D4 | A purchase uses a proposed unit edit that loses | Keep its original quantity and unit pending correction. Do not convert it. |
| D5 | A revoked member reconnects with pending changes, or asks for recovery without the old mailbox | Deny household reads, retries and export. Use the approved mailbox recovery path. |
| D6 | Two offline edits change an unpurchased demand from pieces to boxes and bags, each followed by a purchase | Keep pieces pending choice. Preserve both purchase facts separately without summing across units. |
| D7 | A delayed rename conflict needs a previous label already claimed by another product | Preserve the active claim. Display the fallback with a choice marker until an available name or eligible merge is selected. |
| Catalog default | Two exact-name product creations disagree on the usual unit | Merge product identity and ask for the future default. Preserve existing demand units and purchase snapshots. |
| Late conflict | A choice covers candidates A and B. An unseen, materially different concurrent C arrives | Open a new choice with C. Replaying a covered candidate does not reopen the settled choice. |

## Implementation boundary

The purchase milestone compacts delivery entries while retaining the immutable purchase and undo ledger. Snapshot records use the incremental purchase event schema. The mobile store stages pages in SQLite and installs committed purchases, the optimistic purchase view and the scoped checkpoint in one SQLite transaction. Its guarded recoverPurchases entry point requires a verified session and reconciles scoped purchase receipts while preserving pending work and device sequence history. Broader catalog, list, conflict and purge snapshots require domain writers and recovery logic. The development shopping screen still uses local fixture identities.
