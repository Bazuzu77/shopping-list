BEGIN;

CREATE TABLE sync_households (
    household_id uuid PRIMARY KEY,
    feed_head bigint NOT NULL DEFAULT 0 CHECK (feed_head >= 0)
);

CREATE TABLE sync_purchase_operations (
    household_id uuid NOT NULL REFERENCES sync_households (household_id),
    operation_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('purchase.record', 'purchase.undo')),
    purchase_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    membership_grant_id uuid NOT NULL,
    device_id uuid NOT NULL,
    request jsonb NOT NULL CHECK (jsonb_typeof(request) = 'object'),
    outcome text NOT NULL CHECK (outcome IN ('applied', 'already_undone', 'rejected')),
    CHECK ((kind = 'purchase.record') = (operation_id = purchase_id)),
    CHECK (outcome <> 'already_undone' OR kind = 'purchase.undo'),
    PRIMARY KEY (household_id, operation_id),
    UNIQUE (household_id, operation_id, purchase_id, kind, outcome)
);

CREATE TABLE sync_purchases (
    household_id uuid NOT NULL,
    purchase_id uuid NOT NULL,
    demand_id uuid NOT NULL,
    quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 1000000000),
    product_name_snapshot text NOT NULL CHECK (btrim(product_name_snapshot) <> ''),
    unit_id_snapshot uuid,
    unit_name_snapshot text,
    unit_is_count boolean NOT NULL,
    CHECK ((unit_id_snapshot IS NULL) = (unit_name_snapshot IS NULL)),
    CHECK (unit_name_snapshot IS NULL OR btrim(unit_name_snapshot) <> ''),
    CHECK (NOT (unit_id_snapshot IS NULL OR unit_is_count) OR quantity_milli % 1000 = 0),
    record_target uuid GENERATED ALWAYS AS (purchase_id) STORED,
    record_kind text GENERATED ALWAYS AS ('purchase.record'::text) STORED,
    record_outcome text GENERATED ALWAYS AS ('applied'::text) STORED,
    PRIMARY KEY (household_id, purchase_id),
    FOREIGN KEY (household_id, purchase_id, record_target, record_kind, record_outcome)
        REFERENCES sync_purchase_operations (household_id, operation_id, purchase_id, kind, outcome)
);

CREATE TABLE sync_purchase_changes (
    household_id uuid NOT NULL,
    sequence bigint NOT NULL CHECK (sequence > 0),
    operation_id uuid NOT NULL,
    purchase_id uuid NOT NULL,
    kind text NOT NULL,
    operation_outcome text GENERATED ALWAYS AS ('applied'::text) STORED,
    PRIMARY KEY (household_id, sequence),
    UNIQUE (household_id, operation_id),
    UNIQUE (household_id, purchase_id, kind),
    FOREIGN KEY (household_id, operation_id, purchase_id, kind, operation_outcome)
        REFERENCES sync_purchase_operations (household_id, operation_id, purchase_id, kind, outcome),
    FOREIGN KEY (household_id, purchase_id)
        REFERENCES sync_purchases (household_id, purchase_id)
);

CREATE VIEW sync_purchase_feed AS
SELECT change.household_id, change.sequence, change.operation_id, change.kind,
       change.purchase_id, operation.actor_id,
       CASE WHEN change.kind = 'purchase.record' THEN jsonb_build_object(
           'demand_id', purchase.demand_id,
           'quantity_milli', purchase.quantity_milli,
           'product_name', purchase.product_name_snapshot,
           'unit_id', purchase.unit_id_snapshot,
           'unit_name', purchase.unit_name_snapshot,
           'unit_is_count', purchase.unit_is_count
       ) ELSE '{}'::jsonb END AS payload
FROM sync_purchase_changes AS change
JOIN sync_purchase_operations AS operation USING (household_id, operation_id)
JOIN sync_purchases AS purchase
  ON purchase.household_id = change.household_id AND purchase.purchase_id = change.purchase_id;

CREATE FUNCTION sync_purchase_prevent_rewrite() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Purchase sync history is append-only' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER sync_purchase_operations_immutable
BEFORE UPDATE ON sync_purchase_operations FOR EACH ROW
EXECUTE FUNCTION sync_purchase_prevent_rewrite();

CREATE TRIGGER sync_purchases_immutable
BEFORE UPDATE ON sync_purchases FOR EACH ROW
EXECUTE FUNCTION sync_purchase_prevent_rewrite();

CREATE TRIGGER sync_purchase_changes_immutable
BEFORE UPDATE ON sync_purchase_changes FOR EACH ROW
EXECUTE FUNCTION sync_purchase_prevent_rewrite();

-- Callers supply identity from a verified session and provision grants separately.
CREATE TABLE sync_purchase_grants (
    household_id uuid NOT NULL REFERENCES sync_households (household_id),
    grant_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    device_id uuid NOT NULL,
    revoked_at timestamptz,
    PRIMARY KEY (household_id, grant_id, device_id)
);

CREATE VIEW sync_active_purchase_grants AS
SELECT household_id, grant_id, actor_id, device_id, revoked_at FROM sync_purchase_grants;

CREATE FUNCTION sync_apply_purchase(
    household uuid, grant_id uuid, actor uuid, device uuid,
    operation_id uuid, operation_kind text, target_purchase uuid, operation_request jsonb
) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
    receipt sync_purchase_operations%ROWTYPE;
    next_sequence bigint;
    result text := 'applied';
BEGIN
    PERFORM 1 FROM sync_households WHERE household_id = household FOR UPDATE;
    IF NOT EXISTS (
        SELECT 1 FROM sync_active_purchase_grants AS access
        WHERE access.household_id = household AND access.grant_id = sync_apply_purchase.grant_id
          AND access.actor_id = actor AND access.device_id = device AND access.revoked_at IS NULL
        FOR SHARE
    ) THEN
        RETURN 'forbidden';
    END IF;

    SELECT * INTO receipt FROM sync_purchase_operations AS existing
    WHERE existing.household_id = household
      AND existing.operation_id = sync_apply_purchase.operation_id;
    IF FOUND THEN
        IF (receipt.membership_grant_id, receipt.actor_id, receipt.device_id,
            receipt.kind, receipt.purchase_id, receipt.request) IS DISTINCT FROM
           (grant_id, actor, device, operation_kind, target_purchase, operation_request) THEN
            RETURN 'operation_id_conflict';
        END IF;
        RETURN receipt.outcome;
    END IF;

    IF operation_kind IS NULL OR target_purchase IS NULL OR operation_id IS NULL
       OR jsonb_typeof(operation_request) IS DISTINCT FROM 'object'
       OR operation_kind NOT IN ('purchase.record', 'purchase.undo')
       OR ((operation_kind = 'purchase.record') <> (operation_id = target_purchase)) THEN
        RETURN 'invalid';
    END IF;

    IF operation_kind = 'purchase.undo' THEN
        IF NOT EXISTS (
            SELECT 1 FROM sync_purchases
            WHERE household_id = household AND purchase_id = target_purchase
        ) THEN
            IF EXISTS (
                SELECT 1 FROM sync_purchase_operations AS dependency
                WHERE dependency.household_id = household AND dependency.operation_id = target_purchase
            ) THEN
                RETURN 'invalid_dependency';
            END IF;
            RETURN 'dependency_pending';
        END IF;
        IF EXISTS (
            SELECT 1 FROM sync_purchase_changes
            WHERE household_id = household AND purchase_id = target_purchase AND kind = 'purchase.undo'
        ) THEN
            result := 'already_undone';
        END IF;
    END IF;

    INSERT INTO sync_purchase_operations
        (household_id, operation_id, kind, purchase_id, actor_id, membership_grant_id, device_id, request, outcome)
    VALUES (household, operation_id, operation_kind, target_purchase, actor, grant_id, device, operation_request, result);

    IF result = 'already_undone' THEN
        RETURN result;
    END IF;
    IF operation_kind = 'purchase.record' THEN
        INSERT INTO sync_purchases
            (household_id, purchase_id, demand_id, quantity_milli, product_name_snapshot,
             unit_id_snapshot, unit_name_snapshot, unit_is_count)
        VALUES (household, target_purchase, (operation_request->>'demand_id')::uuid,
                (operation_request->>'quantity_milli')::bigint, operation_request->>'product_name',
                (operation_request->>'unit_id')::uuid, operation_request->>'unit_name',
                COALESCE((operation_request->>'unit_is_count')::boolean, true));
    END IF;
    UPDATE sync_households SET feed_head = feed_head + 1
    WHERE household_id = household RETURNING feed_head INTO next_sequence;
    INSERT INTO sync_purchase_changes (household_id, sequence, operation_id, purchase_id, kind)
    VALUES (household, next_sequence, operation_id, target_purchase, operation_kind);
    RETURN result;
END;
$$;

COMMIT;
