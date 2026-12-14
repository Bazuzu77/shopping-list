package main

import (
	"encoding/json"
	"github.com/jackc/pgx/v5"
	"net/http"
)

type receipt struct {
	ID       string          `json:"operation_id"`
	Kind     string          `json:"kind"`
	Purchase string          `json:"purchase_id"`
	Request  json.RawMessage `json:"request"`
	Outcome  string          `json:"outcome"`
}

func (a *api) receipts(w http.ResponseWriter, r *http.Request) {
	session, h, ok := requestIdentity(w, r)
	if !ok {
		return
	}
	ids := r.URL.Query()["id"]
	if len(ids) == 0 || len(ids) > 100 {
		problem(w, 400, "invalid_batch_size")
		return
	}
	for _, id := range ids {
		if !uuidPattern.MatchString(id) {
			problem(w, 400, "invalid_operation")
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
	member, err := authorize(ctx, tx, session, h, false)
	if err != nil {
		storeError(w, err)
		return
	}
	if member.grant != r.URL.Query().Get("grant") {
		storeError(w, errForbidden)
		return
	}
	rows, err := tx.Query(ctx, `SELECT operation_id::text,kind,purchase_id::text,request,outcome
 FROM sync_purchase_operations WHERE household_id=$1::text::uuid AND actor_id=$2::text::uuid
 AND device_id=$3::text::uuid AND membership_grant_id=$4::text::uuid
 AND operation_id=ANY($5::text[]::uuid[])`, h, member.account, member.device, member.grant, ids)
	if err != nil {
		storeError(w, err)
		return
	}
	receipts, err := pgx.CollectRows(rows, pgx.RowToStructByPos[receipt])
	if err != nil {
		storeError(w, err)
		return
	}
	if receipts == nil {
		receipts = []receipt{}
	}
	if err = tx.Commit(ctx); err != nil {
		storeError(w, err)
		return
	}
	reply(w, 200, map[string]any{"receipts": receipts})
}
