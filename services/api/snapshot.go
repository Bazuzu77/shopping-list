package main

import (
	"errors"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strconv"
)

var errSnapshotRequired = errors.New("snapshot required")

type snapshotPage struct {
	Token   string   `json:"token"`
	Head    string   `json:"head_cursor"`
	Records []change `json:"records"`
	Next    *string  `json:"next_page"`
}

// Purchase records and their effective undos are immutable. Paging this ledger
// through a pinned sequence yields the same records even after feed compaction.
func (a *api) snapshot(w http.ResponseWriter, r *http.Request) {
	session, h, ok := requestIdentity(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	token, after := q.Get("token"), int64(0)
	if token != "" && !uuidPattern.MatchString(token) {
		problem(w, 400, "invalid_cursor")
		return
	}
	if q.Has("page") {
		var err error
		after, err = strconv.ParseInt(q.Get("page"), 10, 64)
		if err != nil || after < 0 || token == "" {
			problem(w, 400, "invalid_page")
			return
		}
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		storeError(w, err)
		return
	}
	defer tx.Rollback(ctx)
	member, err := authorize(ctx, tx, session, h, true)
	if err != nil {
		storeError(w, err)
		return
	}
	var p snapshotPage
	var head int64
	if token == "" {
		var mixed bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM household_changes WHERE household_id=$1::text::uuid)", h).Scan(&mixed); err != nil {
			storeError(w, err)
			return
		}
		if mixed {
			problem(w, http.StatusConflict, "full_domain_snapshot_required")
			return
		}
		err = tx.QueryRow(ctx, `WITH c AS (
    INSERT INTO sync_checkpoints SELECT gen_random_uuid(),household_id,$2::text::uuid,$3::text::uuid,$4::text::uuid,feed_head
    FROM sync_households WHERE household_id=$1::text::uuid RETURNING checkpoint_id,feed_position
  ), m AS (
    INSERT INTO sync_snapshot_manifests SELECT gen_random_uuid(),checkpoint_id,now()+interval '15 minutes' FROM c RETURNING snapshot_id
  ) SELECT checkpoint_id::text,feed_position,snapshot_id::text FROM c,m`, h, member.grant, member.account, member.device).Scan(&p.Head, &head, &p.Token)
	} else {
		p.Token = token
		var expired bool
		err = tx.QueryRow(ctx, `SELECT checkpoint_id::text,feed_position,expires_at<=now() FROM sync_snapshot_manifests JOIN sync_checkpoints USING(checkpoint_id)
   WHERE snapshot_id=$1::text::uuid AND household_id=$2::text::uuid AND grant_id=$3::text::uuid AND account_id=$4::text::uuid AND device_id=$5::text::uuid`, token, h, member.grant, member.account, member.device).Scan(&p.Head, &head, &expired)
		if errors.Is(err, pgx.ErrNoRows) {
			err = errInvalidCursor
		}
		if err == nil && expired {
			err = errSnapshotRequired
		}
	}
	if err != nil {
		storeError(w, err)
		return
	}
	if after > head {
		problem(w, 400, "invalid_page")
		return
	}
	rows, err := tx.Query(ctx, `SELECT sequence,operation_id::text,'purchase',purchase_id::text,kind,payload || jsonb_build_object('actor_id',actor_id)
 FROM sync_purchase_feed WHERE household_id=$1::text::uuid AND sequence>$2 AND sequence<=$3 ORDER BY sequence LIMIT 51`, h, after, head)
	if err != nil {
		storeError(w, err)
		return
	}
	p.Records, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (change, error) {
		var c change
		err := row.Scan(&c.Sequence, &c.OperationID, &c.EntityType, &c.EntityID, &c.Kind, &c.Payload)
		return c, err
	})
	if err != nil {
		storeError(w, err)
		return
	}
	if p.Records == nil {
		p.Records = []change{}
	}
	if len(p.Records) > 50 {
		p.Records = p.Records[:50]
		next := strconv.FormatInt(p.Records[49].Sequence, 10)
		p.Next = &next
	}
	if err = tx.Commit(ctx); err != nil {
		storeError(w, err)
		return
	}
	reply(w, 200, p)
}
