BEGIN;

ALTER TABLE sync_households ADD COLUMN feed_floor bigint NOT NULL DEFAULT 0
    CHECK (feed_floor BETWEEN 0 AND feed_head);

-- The purchase ledger proves an effective undo and is also required for retries.
-- Retain it independently of the shorter-lived incremental delivery index.
CREATE TABLE purchase_delivery (
    household_id uuid NOT NULL,
    sequence bigint NOT NULL,
    PRIMARY KEY (household_id, sequence),
    FOREIGN KEY (household_id, sequence) REFERENCES sync_purchase_changes
);
LOCK TABLE sync_purchase_changes IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO purchase_delivery SELECT household_id, sequence FROM sync_purchase_changes;

CREATE FUNCTION enqueue_purchase_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO purchase_delivery VALUES (NEW.household_id, NEW.sequence);
    RETURN NEW;
END;
$$;
CREATE TRIGGER enqueue_purchase AFTER INSERT ON sync_purchase_changes
FOR EACH ROW EXECUTE FUNCTION enqueue_purchase_delivery();

CREATE OR REPLACE VIEW household_change_feed AS
SELECT household_id, sequence, operation_id, entity_type, entity_id, kind, payload FROM household_changes
UNION ALL
SELECT f.household_id, f.sequence, f.operation_id, 'purchase', f.purchase_id, f.kind,
       f.payload || jsonb_build_object('actor_id', f.actor_id)
FROM sync_purchase_feed f JOIN purchase_delivery USING (household_id, sequence);

CREATE FUNCTION compact_purchase_delivery(h uuid, through_position bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE current_head bigint;
BEGIN
    SELECT feed_head INTO STRICT current_head FROM sync_households WHERE household_id=h FOR UPDATE;
    IF through_position IS NULL OR through_position NOT BETWEEN 0 AND current_head THEN
        RAISE EXCEPTION 'Invalid compaction boundary';
    END IF;
    -- The purchase milestone can reset only households with a purchase-only feed.
    IF EXISTS (SELECT 1 FROM household_changes WHERE household_id=h) THEN
        RAISE EXCEPTION 'Full domain snapshot required';
    END IF;
    UPDATE sync_households SET feed_floor=greatest(feed_floor,through_position) WHERE household_id=h;
    DELETE FROM purchase_delivery WHERE household_id=h AND sequence<=through_position;
END;
$$;
COMMIT;
