package main

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var (
	errInvalidSession = errors.New("invalid session")
	errForbidden      = errors.New("household access denied")
	errInvalidCursor  = errors.New("invalid cursor")
)

type access struct{ account, device, grant string }

type change struct {
	Sequence    int64           `json:"sequence"`
	OperationID string          `json:"operation_id"`
	EntityType  string          `json:"entity_type"`
	EntityID    string          `json:"entity_id"`
	Kind        string          `json:"kind"`
	Payload     json.RawMessage `json:"payload"`
}

type changePage struct {
	Changes []change `json:"changes"`
	Cursor  string   `json:"cursor"`
	HasMore bool     `json:"has_more"`
}

func authorize(ctx context.Context, tx pgx.Tx, session, household string, write bool) (access, error) {
	var member access
	err := tx.QueryRow(ctx, `
        SELECT account_id::text, device_id::text
        FROM app_sessions
        WHERE session_id = $1::text::uuid AND revoked_at IS NULL AND expires_at > clock_timestamp()
        FOR SHARE`, session).Scan(&member.account, &member.device)
	if errors.Is(err, pgx.ErrNoRows) {
		return member, errInvalidSession
	}
	if err != nil {
		return member, err
	}

	if write {
		var locked int
		err = tx.QueryRow(ctx, `
            SELECT 1 FROM sync_households WHERE household_id = $1::text::uuid FOR UPDATE`, household).Scan(&locked)
		if errors.Is(err, pgx.ErrNoRows) {
			return member, errForbidden
		}
		if err != nil {
			return member, err
		}
	}

	err = tx.QueryRow(ctx, `
        SELECT grant_id::text FROM sync_active_purchase_grants
        WHERE household_id = $1::text::uuid AND actor_id = $2::text::uuid AND device_id = $3::text::uuid
          AND revoked_at IS NULL
        FOR SHARE`, household, member.account, member.device).Scan(&member.grant)
	if errors.Is(err, pgx.ErrNoRows) {
		return member, errForbidden
	}
	return member, err
}

func (a *api) apply(ctx context.Context, session, household string, op operation) (operationResult, error) {
	result := operationResult{ID: op.ID}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)

	member, err := authorize(ctx, tx, session, household, true)
	if err != nil {
		return result, err
	}
	if op.GrantID != member.grant {
		result.Status, result.Reason = "rejected", "stale_membership_grant"
		return result, nil
	}
	payload := []byte("{}")
	if op.Payload != nil {
		payload, err = json.Marshal(op.Payload)
		if err != nil {
			return result, err
		}
	}
	var outcome string
	err = tx.QueryRow(ctx, `
        SELECT sync_apply_purchase($1::text::uuid, $2::text::uuid, $3::text::uuid, $4::text::uuid,
            $5::text::uuid, $6, $7::text::uuid, $8::jsonb)`,
		household, member.grant, member.account, member.device, op.ID, op.Kind, op.PurchaseID, payload).Scan(&outcome)
	var constraint *pgconn.PgError
	if errors.As(err, &constraint) && (constraint.Code == "23503" || constraint.Code == "23514") {
		result.Status, result.Reason = "rejected", "invalid_purchase"
		return result, nil
	}
	if err != nil {
		return result, err
	}
	switch outcome {
	case "applied":
		result.Status = "accepted"
	case "already_undone":
		result.Status, result.Reason = "accepted", outcome
	case "dependency_pending":
		result.Status, result.MissingIDs = outcome, []string{op.PurchaseID}
	case "forbidden":
		return result, errForbidden
	case "invalid", "invalid_dependency", "operation_id_conflict", "rejected":
		result.Status, result.Reason = "rejected", outcome
	default:
		return result, errors.New("unexpected database operation outcome")
	}
	return result, tx.Commit(ctx)
}

func (a *api) readChanges(ctx context.Context, session, household, cursor string, limit int) (changePage, error) {
	page := changePage{Changes: []change{}, Cursor: cursor}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return page, err
	}
	defer tx.Rollback(ctx)
	member, err := authorize(ctx, tx, session, household, false)
	if err != nil {
		return page, err
	}

	var position int64
	if cursor != "" {
		err := tx.QueryRow(ctx, `
            SELECT feed_position FROM sync_checkpoints
            WHERE checkpoint_id = $1::text::uuid AND household_id = $2::text::uuid
              AND grant_id = $3::text::uuid AND device_id = $4::text::uuid AND account_id = $5::text::uuid`,
			cursor, household, member.grant, member.device, member.account).Scan(&position)
		if errors.Is(err, pgx.ErrNoRows) {
			return page, errInvalidCursor
		}
		if err != nil {
			return page, err
		}
	}

	var floor int64
	if err := tx.QueryRow(ctx, "SELECT feed_floor FROM sync_households WHERE household_id=$1::text::uuid FOR SHARE", household).Scan(&floor); err != nil {
		return page, err
	}
	if position < floor {
		return page, errSnapshotRequired
	}

	rows, err := tx.Query(ctx, `
        SELECT sequence, operation_id::text, entity_type, entity_id::text, kind, payload
        FROM household_change_feed
        WHERE household_id = $1::text::uuid AND sequence > $2 ORDER BY sequence LIMIT $3`,
		household, position, limit+1)
	if err != nil {
		return page, err
	}
	page.Changes, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (change, error) {
		var entry change
		err := row.Scan(&entry.Sequence, &entry.OperationID, &entry.EntityType, &entry.EntityID, &entry.Kind, &entry.Payload)
		return entry, err
	})
	if err != nil {
		return page, err
	}
	if page.Changes == nil {
		page.Changes = []change{}
	}
	if len(page.Changes) > limit {
		page.HasMore = true
		page.Changes = page.Changes[:limit]
	}
	if len(page.Changes) > 0 {
		position = page.Changes[len(page.Changes)-1].Sequence
	}
	if len(page.Changes) > 0 || cursor == "" {
		err = tx.QueryRow(ctx, `
            INSERT INTO sync_checkpoints
                (checkpoint_id, household_id, grant_id, account_id, device_id, feed_position)
            VALUES (gen_random_uuid(), $1::text::uuid, $2::text::uuid, $3::text::uuid, $4::text::uuid, $5)
            RETURNING checkpoint_id::text`,
			household, member.grant, member.account, member.device, position).Scan(&page.Cursor)
		if err != nil {
			return page, err
		}
	}

	return page, tx.Commit(ctx)
}
