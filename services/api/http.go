package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

const maxBatchBytes = 256 << 10
const maxBatchOperations = 100

var uuidPattern = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

type api struct{ db *pgxpool.Pool }

type operation struct {
	GrantID    string           `json:"membership_grant_id"`
	ID         string           `json:"operation_id"`
	Kind       string           `json:"kind"`
	PurchaseID string           `json:"purchase_id"`
	Payload    *purchasePayload `json:"payload,omitempty"`
}

type purchasePayload struct {
	DemandID      string  `json:"demand_id"`
	QuantityMilli int64   `json:"quantity_milli"`
	ProductName   string  `json:"product_name"`
	UnitID        *string `json:"unit_id,omitempty"`
	UnitName      *string `json:"unit_name,omitempty"`
	UnitIsCount   bool    `json:"unit_is_count"`
}

type operationResult struct {
	ID         string   `json:"operation_id"`
	Status     string   `json:"status"`
	Reason     string   `json:"reason,omitempty"`
	MissingIDs []string `json:"missing_ids,omitempty"`
}

func newHandler(db *pgxpool.Pool) http.Handler {
	service := &api{db: db}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/households/{household}/sync/operations", service.upload)
	mux.HandleFunc("GET /v1/households/{household}/sync/changes", service.changes)
	mux.HandleFunc("GET /v1/households/{household}/sync/snapshot", service.snapshot)
	mux.HandleFunc("GET /v1/households/{household}/sync/receipts", service.receipts)
	return mux
}

func (a *api) upload(w http.ResponseWriter, r *http.Request) {
	session, household, ok := requestIdentity(w, r)
	if !ok {
		return
	}

	var envelope struct {
		Operations []operation `json:"operations"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBatchBytes))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&envelope); err != nil {
		badUpload(w, err)
		return
	}
	var extra json.RawMessage
	if err := decoder.Decode(&extra); err != io.EOF {
		badUpload(w, err)
		return
	}
	if len(envelope.Operations) == 0 || len(envelope.Operations) > maxBatchOperations {
		problem(w, http.StatusBadRequest, "invalid_batch_size")
		return
	}

	results := make([]operationResult, 0, len(envelope.Operations))
	for _, op := range envelope.Operations {
		if !validOperation(op) {
			problem(w, http.StatusBadRequest, "invalid_operation")
			return
		}
	}
	for _, op := range envelope.Operations {
		result, err := a.apply(r.Context(), session, household, op)
		if err != nil {
			storeError(w, err)
			return
		}
		results = append(results, result)
	}
	reply(w, http.StatusOK, map[string]any{"results": results})
}

func validOperation(op operation) bool {
	if !uuidPattern.MatchString(op.GrantID) || !uuidPattern.MatchString(op.ID) || !uuidPattern.MatchString(op.PurchaseID) {
		return false
	}
	if op.Kind == "purchase.undo" {
		return op.ID != op.PurchaseID && op.Payload == nil
	}
	if op.Kind != "purchase.record" || op.ID != op.PurchaseID || op.Payload == nil {
		return false
	}
	p := op.Payload
	if !uuidPattern.MatchString(p.DemandID) || p.QuantityMilli < 1 || p.QuantityMilli > 1_000_000_000 ||
		strings.TrimSpace(p.ProductName) == "" || len(p.ProductName) > 1024 {
		return false
	}
	if p.UnitID == nil {
		return p.UnitName == nil && p.UnitIsCount && p.QuantityMilli%1000 == 0
	}
	return uuidPattern.MatchString(*p.UnitID) && p.UnitName != nil &&
		strings.TrimSpace(*p.UnitName) != "" && len(*p.UnitName) <= 1024 &&
		(!p.UnitIsCount || p.QuantityMilli%1000 == 0)
}

func (a *api) changes(w http.ResponseWriter, r *http.Request) {
	session, household, ok := requestIdentity(w, r)
	if !ok {
		return
	}
	cursor := r.URL.Query().Get("cursor")
	if cursor != "" && !uuidPattern.MatchString(cursor) {
		problem(w, http.StatusBadRequest, "invalid_cursor")
		return
	}
	limit := 50
	if value := r.URL.Query().Get("limit"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1 || n > 100 {
			problem(w, http.StatusBadRequest, "invalid_limit")
			return
		}
		limit = n
	}
	page, err := a.readChanges(r.Context(), session, household, cursor, limit)
	if err != nil {
		storeError(w, err)
		return
	}
	reply(w, http.StatusOK, page)
}

func requestIdentity(w http.ResponseWriter, r *http.Request) (string, string, bool) {
	scheme, token, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") || !uuidPattern.MatchString(token) {
		w.Header().Set("WWW-Authenticate", "Bearer")
		problem(w, http.StatusUnauthorized, "invalid_session")
		return "", "", false
	}
	household := r.PathValue("household")
	if !uuidPattern.MatchString(household) {
		problem(w, http.StatusBadRequest, "invalid_household")
		return "", "", false
	}
	return token, household, true
}

func badUpload(w http.ResponseWriter, err error) {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		problem(w, http.StatusRequestEntityTooLarge, "batch_too_large")
		return
	}
	problem(w, http.StatusBadRequest, "invalid_json")
}

func storeError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, errInvalidSession):
		w.Header().Set("WWW-Authenticate", "Bearer")
		problem(w, http.StatusUnauthorized, "invalid_session")
	case errors.Is(err, errForbidden):
		problem(w, http.StatusForbidden, "household_access_denied")
	case errors.Is(err, errSnapshotRequired):
		problem(w, http.StatusGone, "snapshot_required")
	case errors.Is(err, errInvalidCursor):
		problem(w, http.StatusBadRequest, "invalid_cursor")
	default:
		log.Printf("sync request failed (%T)", err)
		problem(w, http.StatusServiceUnavailable, "retry_later")
	}
}

func problem(w http.ResponseWriter, status int, code string) {
	reply(w, status, map[string]string{"error": code})
}

func reply(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		log.Printf("sync response could not be written (%T)", err)
	}
}
