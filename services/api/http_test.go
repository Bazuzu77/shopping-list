package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPurchaseSyncAgainstPostgres(t *testing.T) {
	dsn := os.Getenv("SHOPPING_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set SHOPPING_TEST_DATABASE_URL to a fresh, migrated test database")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	seed := `
        INSERT INTO sync_households (household_id) VALUES ('@1'), ('@2');
        INSERT INTO households VALUES ('@1', 'Home', 'active'), ('@2', 'Other home', 'active');
        INSERT INTO accounts VALUES ('@3','active'), ('@4','active');
        INSERT INTO devices (device_id, account_id) VALUES ('@5','@3'), ('@6','@4');
        INSERT INTO app_sessions (session_id, account_id, device_id, expires_at)
        VALUES ('@7','@3','@5',now()+interval '1 hour'), ('@8','@4','@6',now()+interval '1 hour');
        INSERT INTO household_memberships (household_id, membership_id, account_id, display_name, normalized_name, role)
        VALUES ('@1','@9','@3','Alice','alice','owner'), ('@1','@10','@4','Ben','ben','member');
        INSERT INTO household_membership_grants (household_id, grant_id, membership_id, account_id)
        VALUES ('@1','@11','@9','@3'), ('@1','@12','@10','@4');
        INSERT INTO sync_purchase_grants (household_id, grant_id, actor_id, device_id)
        VALUES ('@1','@11','@3','@5'), ('@1','@12','@4','@6');
        INSERT INTO products (household_id, product_id, name, normalized_name) VALUES ('@1','@13','Milk','milk');
        INSERT INTO shopping_lists VALUES ('@1','@14','Weekend','weekend','active');
        INSERT INTO demands (household_id, demand_id, list_id, product_id, generation_id, requested_milli, state)
        VALUES ('@1','@15','@14','@13','@15',2000,'active');
    `
	for i := 15; i >= 1; i-- {
		seed = strings.ReplaceAll(seed, fmt.Sprintf("@%d", i), testID(i))
	}
	if _, err := db.Exec(ctx, seed); err != nil {
		t.Fatal(err)
	}
	handler := newHandler(db)
	route := "/v1/households/" + testID(1) + "/sync/"
	send := func(method, path, session string, input, output any, status int) {
		t.Helper()
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		request := httptest.NewRequest(method, path, bytes.NewReader(body))
		request.Header.Set("Authorization", "Bearer "+session)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != status {
			t.Fatalf("%s %s: got HTTP %d, want %d, body %s", method, path, response.Code, status, response.Body)
		}
		if output != nil {
			if err := json.Unmarshal(response.Body.Bytes(), output); err != nil {
				t.Fatal(err)
			}
		}
	}

	upload := func(session string, op operation, status, reason string) {
		t.Helper()
		var response struct{ Results []operationResult }
		send(http.MethodPost, route+"operations", session, map[string]any{"operations": []operation{op}}, &response, http.StatusOK)
		if len(response.Results) != 1 || response.Results[0].Status != status || response.Results[0].Reason != reason {
			t.Fatalf("unexpected operation result: %+v", response.Results)
		}
		if status == "dependency_pending" && (len(response.Results[0].MissingIDs) != 1 || response.Results[0].MissingIDs[0] != op.PurchaseID) {
			t.Fatalf("unexpected dependency: %+v", response.Results)
		}
	}
	payload := &purchasePayload{DemandID: testID(15), QuantityMilli: 1000, ProductName: "Milk", UnitIsCount: true}
	buyA := operation{ID: testID(16), GrantID: testID(11), Kind: "purchase.record", PurchaseID: testID(16), Payload: payload}
	buyB := operation{ID: testID(17), GrantID: testID(12), Kind: "purchase.record", PurchaseID: testID(17), Payload: payload}
	undoA := operation{ID: testID(18), GrantID: testID(11), Kind: "purchase.undo", PurchaseID: testID(16)}
	upload(testID(7), undoA, "dependency_pending", "")
	upload(testID(7), buyA, "accepted", "")
	upload(testID(8), buyB, "accepted", "")
	upload(testID(7), buyA, "accepted", "")
	upload(testID(7), undoA, "accepted", "")
	upload(testID(7), undoA, "accepted", "")

	var ledger struct{ Receipts []receipt }
	receiptPath := route + "receipts?grant=" + testID(11) + "&id=" + buyA.ID + "&id=" + buyB.ID
	send(http.MethodGet, receiptPath, testID(7), nil, &ledger, http.StatusOK)
	if len(ledger.Receipts) != 1 || ledger.Receipts[0].ID != buyA.ID || ledger.Receipts[0].Outcome != "applied" {
		t.Fatalf("bad receipts: %+v", ledger)
	}
	send(http.MethodGet, receiptPath, testID(8), nil, nil, http.StatusForbidden)
	var first, remaining changePage
	send(http.MethodGet, route+"changes?limit=1", testID(7), nil, &first, http.StatusOK)
	if !first.HasMore || len(first.Changes) != 1 || first.Changes[0].Kind != "purchase.record" || first.Changes[0].Sequence != 1 {
		t.Fatalf("unexpected first page: %+v", first)
	}
	send(http.MethodGet, route+"changes?cursor="+first.Cursor, testID(8), nil, nil, http.StatusBadRequest)
	send(http.MethodGet, route+"changes?cursor="+first.Cursor, testID(7), nil, &remaining, http.StatusOK)
	if remaining.HasMore || len(remaining.Changes) != 2 || remaining.Changes[1].Kind != "purchase.undo" || remaining.Changes[1].Sequence != 3 {
		t.Fatalf("unexpected second page: %+v", remaining)
	}
	var ben changePage
	send(http.MethodGet, route+"changes", testID(8), nil, &ben, http.StatusOK)
	if len(ben.Changes) != 3 || ben.Changes[1].EntityID != buyB.PurchaseID {
		t.Fatalf("unexpected Ben feed: %+v", ben)
	}
	send(http.MethodGet, "/v1/households/"+testID(2)+"/sync/changes", testID(7), nil, nil, http.StatusForbidden)

	if _, err := db.Exec(ctx, "SELECT compact_purchase_delivery($1::text::uuid,3)", testID(1)); err != nil {
		t.Fatal(err)
	}
	send(http.MethodGet, route+"changes?cursor="+first.Cursor, testID(7), nil, nil, http.StatusGone)
	send(http.MethodGet, route+"changes?cursor="+first.Cursor, testID(8), nil, nil, http.StatusBadRequest)
	upload(testID(7), buyA, "accepted", "")
	var snap snapshotPage
	send(http.MethodGet, route+"snapshot", testID(7), nil, &snap, http.StatusOK)
	if len(snap.Records) != 3 || snap.Records[2].Kind != "purchase.undo" || snap.Next != nil {
		t.Fatalf("bad reset: %+v", snap)
	}
	send(http.MethodGet, route+"snapshot?token="+snap.Token, testID(8), nil, nil, http.StatusBadRequest)
	buyLater := buyB
	buyLater.ID = testID(19)
	buyLater.PurchaseID = buyLater.ID
	upload(testID(8), buyLater, "accepted", "")
	var repeated snapshotPage
	send(http.MethodGet, route+"snapshot?token="+snap.Token, testID(7), nil, &repeated, http.StatusOK)
	if len(repeated.Records) != 3 || repeated.Head != snap.Head {
		t.Fatal("snapshot moved")
	}
	send(http.MethodGet, route+"changes?cursor="+snap.Head, testID(7), nil, &remaining, http.StatusOK)
	if len(remaining.Changes) != 1 || remaining.Changes[0].EntityID != buyLater.ID {
		t.Fatal("lost post-snapshot change")
	}
	for n := 20; n < 69; n++ {
		buy := buyA
		buy.ID = testID(n)
		buy.PurchaseID = buy.ID
		upload(testID(7), buy, "accepted", "")
	}
	var large, tail snapshotPage
	send(http.MethodGet, route+"snapshot", testID(7), nil, &large, http.StatusOK)
	if len(large.Records) != 50 || large.Next == nil {
		t.Fatalf("bad paging: %+v", large)
	}
	continuation := route + "snapshot?token=" + large.Token + "&page=" + *large.Next
	send(http.MethodGet, continuation, testID(7), nil, &tail, http.StatusOK)
	if len(tail.Records) != 3 || tail.Records[0].Sequence != 51 || tail.Next != nil || tail.Head != large.Head {
		t.Fatal("bad continuation")
	}
	if _, err := db.Exec(ctx, "UPDATE sync_snapshot_manifests SET expires_at=now() WHERE snapshot_id=$1::text::uuid", large.Token); err != nil {
		t.Fatal(err)
	}
	send(http.MethodGet, continuation, testID(7), nil, nil, http.StatusGone)
	if _, err := db.Exec(ctx, "UPDATE household_membership_grants SET revoked_at=now() WHERE grant_id=$1::text::uuid", testID(11)); err != nil {
		t.Fatal(err)
	}
	send(http.MethodGet, route+"snapshot?token="+snap.Token, testID(7), nil, nil, http.StatusForbidden)
	send(http.MethodPost, route+"operations", testID(7), map[string]any{"operations": []operation{buyA}}, nil, http.StatusForbidden)
	send(http.MethodGet, route+"changes", testID(7), nil, nil, http.StatusForbidden)
}

func testID(number int) string {
	return fmt.Sprintf("20000000-0000-0000-0000-%012d", number)
}
