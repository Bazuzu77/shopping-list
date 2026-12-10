BEGIN;

CREATE TABLE sync_households (
    household_id uuid PRIMARY KEY,
    feed_head bigint NOT NULL DEFAULT 0 CHECK (feed_head >= 0)
);

CREATE TABLE sync_purchase_operations (
    household_id uuid NOT NULL REFERENCES sync_households (household_id),
    operation_id uuid NOT NULL,
    request jsonb NOT NULL,
    outcome jsonb NOT NULL,
    PRIMARY KEY (household_id, operation_id)
);

CREATE TABLE sync_purchases (
    household_id uuid NOT NULL,
    purchase_id uuid NOT NULL,
    demand_id uuid NOT NULL,
    purchaser_id uuid NOT NULL,
    quantity numeric NOT NULL CHECK (quantity > 0 AND quantity < 'Infinity'::numeric),
    undo_operation_id uuid,
    PRIMARY KEY (household_id, purchase_id),
    FOREIGN KEY (household_id, purchase_id)
        REFERENCES sync_purchase_operations (household_id, operation_id),
    FOREIGN KEY (household_id, undo_operation_id)
        REFERENCES sync_purchase_operations (household_id, operation_id),
    UNIQUE (household_id, undo_operation_id)
);

CREATE TABLE sync_purchase_changes (
    household_id uuid NOT NULL,
    sequence bigint NOT NULL CHECK (sequence > 0),
    operation_id uuid NOT NULL,
    purchase_id uuid NOT NULL,
    PRIMARY KEY (household_id, sequence),
    UNIQUE (household_id, operation_id),
    FOREIGN KEY (household_id, operation_id)
        REFERENCES sync_purchase_operations (household_id, operation_id),
    FOREIGN KEY (household_id, purchase_id)
        REFERENCES sync_purchases (household_id, purchase_id)
);

COMMIT;
