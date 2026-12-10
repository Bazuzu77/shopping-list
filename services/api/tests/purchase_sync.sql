BEGIN;

DO $$
DECLARE
    household uuid := '00000000-0000-0000-0000-000000000001';
    other_household uuid := '00000000-0000-0000-0000-000000000002';
    actor_a uuid := '00000000-0000-0000-0000-000000000003';
    actor_b uuid := '00000000-0000-0000-0000-000000000004';
    grant_a uuid := '00000000-0000-0000-0000-000000000005';
    grant_b uuid := '00000000-0000-0000-0000-000000000006';
    device_a uuid := '00000000-0000-0000-0000-000000000007';
    device_b uuid := '00000000-0000-0000-0000-000000000008';
    purchase_a uuid := '00000000-0000-0000-0000-000000000009';
    purchase_b uuid := '00000000-0000-0000-0000-000000000010';
    undo_a uuid := '00000000-0000-0000-0000-000000000011';
    undo_b uuid := '00000000-0000-0000-0000-000000000012';
    bad uuid := '00000000-0000-0000-0000-000000000013';
    request_body jsonb := '{"demand_id":"00000000-0000-0000-0000-000000000014","quantity_milli":1000,"product_name":"Milk"}';
    first_page sync_purchase_feed%ROWTYPE;
    next_page sync_purchase_feed%ROWTYPE;
BEGIN
    INSERT INTO sync_households (household_id) VALUES (household), (other_household);
    INSERT INTO sync_purchase_grants (household_id, grant_id, actor_id, device_id)
    VALUES (household, grant_a, actor_a, device_a), (household, grant_b, actor_b, device_b);

    ASSERT sync_apply_purchase(household, grant_a, actor_a, device_a, undo_a,
        'purchase.undo', purchase_a, '{}') = 'dependency_pending';
    ASSERT NOT EXISTS (SELECT 1 FROM sync_purchase_operations WHERE operation_id = undo_a);
    ASSERT sync_apply_purchase(household, grant_a, actor_a, device_a, purchase_a,
        'purchase.record', purchase_a, request_body) = 'applied';
    ASSERT sync_apply_purchase(household, grant_a, actor_a, device_a, purchase_a,
        'purchase.record', purchase_a, request_body) = 'applied';
    ASSERT sync_apply_purchase(household, grant_a, actor_a, device_a, purchase_a,
        'purchase.record', purchase_a, request_body || '{"quantity_milli":2000}') = 'operation_id_conflict';
    ASSERT sync_apply_purchase(household, grant_a, actor_a, device_a, undo_a,
        'purchase.undo', purchase_a, '{}') = 'applied';
    ASSERT sync_apply_purchase(household, grant_a, actor_a, device_a, undo_a,
        'purchase.undo', purchase_a, '{}') = 'applied';
    ASSERT sync_apply_purchase(household, grant_b, actor_b, device_b, purchase_b,
        'purchase.record', purchase_b, request_body) = 'applied';
    ASSERT sync_apply_purchase(household, grant_b, actor_b, device_b, undo_b,
        'purchase.undo', purchase_a, '{}') = 'already_undone';
    ASSERT sync_apply_purchase(household, grant_b, actor_b, device_b, undo_a,
        'purchase.undo', purchase_a, '{}') = 'operation_id_conflict';
    ASSERT sync_apply_purchase(other_household, grant_a, actor_a, device_a, purchase_a,
        'purchase.record', purchase_a, request_body) = 'forbidden';

    SELECT * INTO STRICT first_page FROM sync_purchase_feed
    WHERE household_id = household ORDER BY sequence LIMIT 1;
    SELECT * INTO STRICT next_page FROM sync_purchase_feed
    WHERE household_id = household AND sequence > first_page.sequence ORDER BY sequence LIMIT 1;
    ASSERT first_page.kind = 'purchase.record' AND first_page.payload->>'quantity_milli' = '1000';
    ASSERT next_page.kind = 'purchase.undo' AND next_page.actor_id = actor_a;
    ASSERT (SELECT feed_head FROM sync_households WHERE household_id = household) = 3;
    ASSERT (SELECT count(*) FROM sync_purchase_feed WHERE household_id = household) = 3;

    BEGIN
        INSERT INTO sync_purchase_changes (household_id, sequence, operation_id, purchase_id, kind)
        VALUES (household, 4, undo_b, purchase_b, 'purchase.undo');
        RAISE EXCEPTION 'An unrelated or unapplied operation produced a feed entry';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO sync_purchase_operations
            (household_id, operation_id, kind, purchase_id, actor_id, membership_grant_id, device_id, request, outcome)
        VALUES (household, bad, 'purchase.undo', bad, actor_a, grant_a, device_a, '{}', 'applied');
        RAISE EXCEPTION 'A self-targeting undo was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        PERFORM sync_apply_purchase(household, grant_a, actor_a, device_a, bad,
            'purchase.record', bad, request_body || '{"quantity_milli":1001}');
        RAISE EXCEPTION 'A fractional count-unit purchase was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    ASSERT NOT EXISTS (SELECT 1 FROM sync_purchase_operations WHERE operation_id = bad);
    ASSERT (SELECT feed_head FROM sync_households WHERE household_id = household) = 3;

    UPDATE sync_purchase_grants SET revoked_at = now() WHERE grant_id = grant_a;
    ASSERT sync_apply_purchase(household, grant_a, actor_a, device_a, purchase_a,
        'purchase.record', purchase_a, request_body) = 'forbidden';
END;
$$;

ROLLBACK;
