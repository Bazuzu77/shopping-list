# Purchase sync API

This service handles the two-member purchase and undo milestone. Apply PostgreSQL migrations in numeric order, then run `go run .` from `services/api` with `SHOPPING_DATABASE_URL` set. The default listener is `127.0.0.1:8080`. Set `SHOPPING_API_ADDR` to change it.

The API expects an existing, unexpired application session and a device-bound household grant. For a local milestone run, provision two test members, their devices and random session IDs in a test database. Use the session ID as the bearer credential and keep it private. Session issuance, production sign-in, and mobile integration are pending.

## Upload operations

Send `POST /v1/households/{household_id}/sync/operations` with `Authorization: Bearer <session-id>`. Use lowercase UUIDs. The body contains an `operations` array with 1 to 100 entries and a 256 KiB limit.

| Field | Purchase | Undo |
| --- | --- | --- |
| `operation_id` | New UUID, also used as the purchase ID | New UUID |
| `membership_grant_id` | Grant from when the operation was queued | Same |
| `kind` | `purchase.record` | `purchase.undo` |
| `purchase_id` | The operation ID | The original purchase ID |
| `payload` | `demand_id`, `quantity_milli`, `product_name`, `unit_is_count`, and optional paired `unit_id` and `unit_name` | Omit |

Results are returned in request order. Each operation commits independently. Resend the same operation IDs and payloads if the batch reply is lost. An early undo receives `dependency_pending` and the purchase ID in `missing_ids`. An accepted second undo with a different ID returns `already_undone` as its reason. Rejected operations include a reason.

## Read shared changes

Send `GET /v1/households/{household_id}/sync/changes` with the same bearer header. Omit `cursor` on the first read. Use the returned `cursor` for the next read after saving the page locally. The cursor is tied to the current account, device, grant, and household. The optional `limit` ranges from 1 to 100 and defaults to 50. The reply contains `changes`, `cursor`, and `has_more`.

Apply migration 0003 before running the API. To trim incremental purchase delivery through a committed sequence, call compact_purchase_delivery(household_uuid, sequence). This keeps purchase facts, effective undos and idempotency receipts. A checkpoint below the floor receives HTTP 410 snapshot_required. Foreign checkpoints receive HTTP 400.

Read GET /v1/households/{household_id}/sync/snapshot with the same bearer token. Each page contains up to 50 immutable purchase events under records, a token, head_cursor and next_page. Pass token and page=next_page to continue. A null next_page completes the snapshot. Tokens expire after 15 minutes. Install the entire purchase ledger and head_cursor together, preserve local pending operations, then download changes from that cursor. The endpoint supports the purchase-only milestone.

## Verification

Run `go test ./...`. To exercise the HTTP handlers and PostgreSQL together, set `SHOPPING_TEST_DATABASE_URL` to a **fresh disposable database** with all migrations applied, then run `go test -count=1 ./...`. The test writes two sessions and a household, and verifies retries, ordered catch-up, cursor isolation, and access revocation.

Read GET /v1/households/{household_id}/sync/receipts?grant={grant_id}&id={operation_id} to reconcile an ambiguous upload. Repeat id up to 100 times. Only durable outcomes for the authenticated account, grant and device are returned. The client retires a matching accepted command once its effect is present in the committed projection.
