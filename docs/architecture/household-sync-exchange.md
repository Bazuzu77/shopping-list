# Household sync exchange

Implementation target for [#9](https://github.com/Bazuzu77/shopping-list/issues/9) and [#10](https://github.com/Bazuzu77/shopping-list/issues/10). The running purchase-only API remains documented in [the service README](../../services/api/README.md) and [the purchase reset walkthrough](offline-sync-reset.md). The full-domain exchange below uses a separate version so older phones continue to interpret their purchase-only snapshots correctly.

## Wire conventions

Use JSON over HTTPS under `/v2/households/{household_id}/sync`. Every request carries a bearer session. Derive account and device from the session and check current household access on every page, receipt lookup and retry. Examples abbreviate lowercase UUIDs as letters. Cursors and snapshot tokens are opaque strings. Quantities are integer thousandths sent as base-10 strings (one carton is `"1000"`). Encode operation sequences, committed change sequences and revisions as positive decimal strings. Reserve head_sequence "0" for the empty household. Its scoped cursor resumes immediately before group "1". Times on phones have no ordering authority.

## Send pending work

`POST /operations` takes 1–100 operations and at most 256 KiB. Each operation has the fields shown below. The base is the last installed cursor, or null before first download. Keep it unchanged on retry. The target ID identifies the original entity even after a merge. Dependencies identify prerequisite operations. Field heads identify the writes the editor observed for the edited field. An empty set means none observed. Device sequence orders this device's outbox and cannot establish causality between phones.

```json
{"operations":[{"operation_id":"Q","membership_grant_id":"G","device_sequence":"12","base_checkpoint":"C","depends_on":["D1"],"observed_field_heads":["D1"],"target":{"type":"demand","id":"D"},"kind":"demand.quantity.set","payload":{"quantity_milli":"3000"}}]}
```

```json
{"results":[{"operation_id":"Q","status":"accepted","result_ids":["D"]}]}
```

Process in array order with one household transaction per operation. Commit effects, receipt and change group together. Return HTTP 200 with one result per input in order. A lost connection can leave a committed prefix. Resend the original batch. Compare the canonical decoded request including dependencies and original grant before replaying a terminal result. A reused ID with different intent gets `rejected/operation_id_conflict` and leaves the original receipt intact.

| Status | Additional response fields | Client action |
| --- | --- | --- |
| accepted | result_ids (array, possibly empty) | Retain pending overlay until corresponding committed effects are installed. An accepted write can create a household choice. |
| dependency_pending | missing_ids (nonempty array) | Retry the same intent after prerequisites. No terminal receipt. |
| rejected | reason (string), result_ids (array) | Stop retrying. Surface the reason. For purged targets discard the payload and show the approved notice. For stale choices fetch current conflict state. |

Reject malformed envelopes with 400 invalid_request, oversized bodies with 413 batch_too_large, invalid sessions with 401 session_required and revoked membership with 403 household_access_denied. These errors have the shape `{"error":"code"}`. An old grant submitted under a valid new membership receives rejected/grant_replaced without revealing old results. Recheck access before exposing receipts. A dependent purchase whose unit change loses gets an explicit correction record retaining its quantity and unit.

## Download and restart

`GET /changes?cursor=C&limit=50` returns the envelope below. Limit counts complete transaction groups, ranges from 1 to 100 and defaults to 50. Omit cursor for the beginning of retained history if complete, otherwise bootstrap via snapshot. Within a group apply all records together. Groups follow committed household sequence. Each upsert contains a complete record, including stable causal heads needed for subsequent edits. A removal carries action "remove", type and ID. Removing an absent record succeeds. Ordinary recoverable deletion is an upsert with deleted state. Permanent erasure includes a purge marker and removals. Upserts and removes are keyed by household, type and ID.

```json
{"changes":[{"sequence":"19","operation_ids":["Q"],"records":[{"type":"demand_quantity","id":"D","action":"upsert","value":{"quantity_milli":"3000","heads":["Q"]}}]}],"cursor":"C19","has_more":false}
```

Apply records to the committed layer, retire covered outbox operations, rebuild the pending overlay and save the returned cursor in one SQLite transaction. An empty page has an empty changes array and a valid cursor. Continue while has_more is true. Upload replies never move the download cursor.

| Request | Successful reply | Recovery |
| --- | --- | --- |
| GET /receipts?grant=G&id=Q (repeat id up to 100 times) | {"results":[{"operation_id":"Q","status":"accepted","result_ids":["D"],"sequence":"19"}]} | Scope by original grant, device and account. A terminal rejection includes reason and null sequence. An unknown ID returns status unknown. Replay unknown operations unchanged after reconciliation. |
| GET /snapshot | {"token":"T","head_cursor":"C19","head_sequence":"19","records":[],"next_page":"P2"} | Pin one committed head and stable record order. Records use the change-record format. Include the full authorized projection, aliases, conflict revisions, generation state and suppression markers. |
| GET /snapshot?token=T&page=P2 | Same envelope, with next_page null on the last page | Repeat pages safely. Stage by token. On expiry discard staging and request a new first page. |

A valid expired download cursor or snapshot token gets HTTP 410 snapshot_required. A malformed or foreign cursor or token gets 400 invalid_cursor or invalid_token. On 403 stop, hide the household and block its queue. Never replay it under another account or membership generation. Private notices are outside the household snapshot.

Install the completed snapshot and its cursor atomically. Accept a receipt as covered only if its effects are at or before the snapshot head. Keep later accepted operations pending locally until the corresponding group arrives. Preserve unknown operations and dependency edges, recompute their overlay against the installed state, and resume at the pinned cursor. A crash during staging leaves the previous committed state usable. The [retention table](offline-sync-reset.md#what-must-survive-compaction) applies after delivery history expires. Retain minimal non-content suppression and deduplication evidence for purged identities and enforce erasure on backup restore.

## Worked conformance cases

IDs denote distinct intents unless repeated. Parallel writes below share a base and do not observe one another. Each expected state applies after all authorized clients catch up.

| Input and delivery | Expected committed result |
| --- | --- |
| P buys 1000, its reply is lost. Retry P, then deliver independent B buying 2000 against a 2000 request. | Two purchase IDs, 3000 bought, 1000 extra. The repeated P returns its original receipt. |
| Undo U depends on P. Deliver U, P, U. | First U gets missing_ids [P]. P and second U commit once each. P contributes zero. |
| A sets 2000, B sets 3000. Then C observes both and sets 1000. | Larger policy yields 3000, smaller yields 2000, Ask provisionally displays 3000 and opens a choice. After an automatic resolution, informed C sets 1000. Changing policy does not recompute the old decision. |
| A and B assign different buyers. Submit two answers for conflict K revision 1 with the same candidate set. | Unassigned while open. First valid answer commits. Second receives rejected/already_resolved with K as a result ID. A changed open revision gets rejected/stale_revision. |
| D1: phone A saw yesterday's generation finished and starts G2. B submits an addition whose base cannot distinguish G1 and G2. | Keep old purchases on G1, preserve B's contribution, offer merge with G2 or keep separate. Neither option reapplies G1 purchases. |
| D2: deletion X races purchase P, then U undoes P. | Purchase keeps the item/list visible. U removes P's contribution. X stays defeated after U and after replay of X. |
| D3: two saved units litre/liter are proposed for merge. Separately propose gram/kilogram. | Require explicit same-measure and same-scale confirmation for the first pair. Preserve quantities and aliases. Reject unequal scales for the second pair. |
| D4: A changes cartons to litres and buys 1500 milli-litres under that edit. B independently buys one carton. | Carton purchase defeats the unit change. Count the carton. Preserve A's 1.5 litres for correction with original attribution. |
| D5: membership G is revoked while P is queued. Later the account rejoins under G2, or loses access to its old email. | Deny household reads/export on removal. G2 cannot replay P under G. Mailbox recovery stays with the email provider. |
| D6: unpurchased item in pieces. A selects kg, B selects cartons, each records a purchase in that unit. | Keep pieces and open one unit choice. Preserve affected purchases separately for correction. No mixed-unit total. |
| D7: P needs its previous name Milk after a rename conflict, but Q has legitimately claimed Milk. | Q keeps its claim. P remains accessible by ID with a temporary needs-name label, until an available rename or eligible merge. |
| Cursors expire after P commits and its reply is lost. Snapshot pins head 19. B buys while page 2 downloads, at sequence 20. | Receipt for P at or below 19 retires P on snapshot install. Fetching changes after head 19 delivers B once. Restarting before install retains the old cursor and pending P. |

## Two decisions for implementers

**Catalog defaults.** Concurrent creates of the same normalized active product with defaults carton and litre yield one canonical product with aliases to both original IDs. Open a choice for the future usual unit. Ask for an explicit unit on new entries until resolved. Choosing carton affects future defaults only. Existing litre demands and purchases retain their units and never auto-merge with carton entries. This follows the approved separation of catalog defaults, per-entry overrides and exact-unit matching.

**Late conflict candidates.** A resolution carries conflict ID, revision, full observed candidate set and chosen value. When a third concurrent candidate arrives before resolution, extend the set and increment the revision. After closure preserve the winning decision and coverage. A retry or equivalent value creates no new attention item. A materially different unseen candidate creates a successor conflict with a new ID, the settled value as its base and the late candidate preserved. An informed later edit observing the resolution is an ordinary edit. This preserves first-valid-choice semantics and the late editor's intent. Bind the household policy when each new conflict is detected.

## Normative wire types and replay fixtures

The [wire types](household-sync-wire.ts) enumerate supported offline commands, their target and payload, and the complete projection records. Use exact property names. Every listed field is required, including nullable fields. Use empty arrays for empty sets and objects for empty maps. Reject unknown upload kinds and unexpected upload fields with 400 invalid_request before processing the batch. Clients receiving an unsupported projection type must stop before committing that page and request a compatible client version. Online account, membership administration and permanent erasure use separate authorized commands. Their household-visible effects use these projection records.

A create targets the new entity ID. A purchase record targets a fresh purchase ID equal to its operation ID. Undo and correction target the original purchase ID. A candidate ID identifies its originating field write. Heads are operation IDs. Field-map keys use the value's wire property names. A defeated delete stays in defeated_delete_ids after the rescuing purchase is undone. Use the original entity ID as the alias record ID, the originating addition ID as the contribution ID, and the original purchase ID as the correction record ID. A resolved correction is removed in the same transaction group that installs the corrected outcome. Only purchase records with undone=false count toward a demand.

### Dependency outcomes

Evaluate authentication, grant and purge rules before dependencies. Look up prerequisite outcomes in the authorized household. Accepted prerequisites satisfy the edge. For a terminal rejection return rejected/dependency_rejected with the rejected prerequisite IDs in result_ids and a null receipt sequence. Terminal failures take precedence over unknown IDs. If all known edges are accepted and others are unknown, return dependency_pending with only the unknown IDs. Retry pending work when those outcomes become known.

D4 has one domain-specific exception. When the only failed prerequisite is the unit change on the same demand defeated by a concurrent purchase, and the dependent purchase is otherwise valid, preserve the purchase as a correction. Wait for any other unknown prerequisites first. Atomically accept the dependent operation, create a correction under its purchase ID and emit the correction upsert. Its result_ids contains the correction ID. Its accepted receipt carries the committed group sequence. Retry returns the same receipt and adds no change. If the purchase arrived before the unit conflict became known, atomically remove its counted projection and upsert the correction when resolving the conflict.

### Replaying the JSON examples

The [shared fixtures](household-sync-fixtures.json) use full UUIDs. Each scenario is independent. Session authentication and a current grant are preconditions. For D2, install initial, submit each upload and compare the reply, then request changes at the installed cursor and apply download. Compare final records by (type, id). The final snapshot retains the defeated deletion and the undone purchase. Retrying the original deletion from the final state returns its receipt and an empty download. For D4, seed the rejected prerequisite receipt and the referenced demand and unit, then compare the upload reply, change group and receipt. The correction contributes zero to the shopping total.

For bootstrap, install the empty snapshot and its cursor. Fetch first at C0, save the records and C1 together, and fetch after_first at C1. A crash before local commit repeats first against the old state. A crash after commit resumes at C1. Both paths install group 1 exactly once. The remove example illustrates the change-record shape for retiring a correction.
