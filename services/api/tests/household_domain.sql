BEGIN;

DO $$
DECLARE
    home uuid := '10000000-0000-0000-0000-000000000001';
    elsewhere uuid := '10000000-0000-0000-0000-000000000002';
    alice uuid := '10000000-0000-0000-0000-000000000003';
    phone uuid := '10000000-0000-0000-0000-000000000004';
    member_id uuid := '10000000-0000-0000-0000-000000000005';
    grant_id uuid := '10000000-0000-0000-0000-000000000006';
    carton uuid := '10000000-0000-0000-0000-000000000007';
    milk uuid := '10000000-0000-0000-0000-000000000008';
    weekend uuid := '10000000-0000-0000-0000-000000000009';
    milk_demand uuid := '10000000-0000-0000-0000-000000000010';
    purchase uuid := '10000000-0000-0000-0000-000000000011';
    another_purchase uuid := '10000000-0000-0000-0000-000000000012';
    undo uuid := '10000000-0000-0000-0000-000000000013';
    request_body jsonb;
BEGIN
    INSERT INTO accounts VALUES (alice, 'active');
    INSERT INTO devices (device_id, account_id) VALUES (phone, alice);
    INSERT INTO sync_households (household_id) VALUES (home), (elsewhere);
    INSERT INTO households VALUES (home, 'Home', 'active'), (elsewhere, 'Another home', 'active');
    INSERT INTO household_memberships
        (household_id, membership_id, account_id, display_name, normalized_name, role)
    VALUES (home, member_id, alice, 'Alice', 'alice', 'owner');
    INSERT INTO household_membership_grants (household_id, grant_id, membership_id, account_id)
    VALUES (home, grant_id, member_id, alice);
    INSERT INTO sync_purchase_grants (household_id, grant_id, actor_id, device_id)
    VALUES (home, grant_id, alice, phone);
    INSERT INTO units (household_id, unit_id, name, normalized_name, quantity_mode)
    VALUES (home, carton, 'carton', 'carton', 'count');
    INSERT INTO products (household_id, product_id, name, normalized_name, default_unit_id)
    VALUES (home, milk, 'Milk', 'milk', carton);
    INSERT INTO shopping_lists VALUES (home, weekend, 'Weekend', 'weekend', 'active');
    INSERT INTO demands
        (household_id, demand_id, list_id, product_id, unit_id, generation_id,
         requested_milli, assignee_id, state)
    VALUES (home, milk_demand, weekend, milk, carton, milk_demand, 2000, member_id, 'active');

    BEGIN
        INSERT INTO products (household_id, product_id, name, normalized_name, default_unit_id)
        VALUES (elsewhere, milk, 'Milk', 'milk', carton);
        RAISE EXCEPTION 'A product referenced a unit from another household';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    request_body := jsonb_build_object(
        'demand_id', milk_demand, 'quantity_milli', 1000, 'product_name', 'Milk',
        'unit_id', carton, 'unit_name', 'carton', 'unit_is_count', true);
    ASSERT sync_apply_purchase(home, grant_id, alice, phone, purchase,
        'purchase.record', purchase, request_body) = 'applied';

    BEGIN
        PERFORM sync_apply_purchase(home, grant_id, alice, phone, another_purchase,
            'purchase.record', another_purchase, request_body || jsonb_build_object('demand_id', weekend));
        RAISE EXCEPTION 'A purchase referenced a nonexistent demand';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    ASSERT NOT EXISTS (SELECT 1 FROM sync_purchase_operations WHERE operation_id = another_purchase);
    ASSERT sync_apply_purchase(home, grant_id, alice, phone, undo,
        'purchase.undo', purchase, '{}') = 'applied';

    UPDATE household_membership_grants SET revoked_at = now()
    WHERE household_id = home AND household_membership_grants.grant_id = '10000000-0000-0000-0000-000000000006';
    ASSERT sync_apply_purchase(home, grant_id, alice, phone, purchase,
        'purchase.record', purchase, request_body) = 'forbidden';
    ASSERT (SELECT feed_head FROM sync_households WHERE household_id = home) = 2;
END;
$$;

ROLLBACK;
