BEGIN;

CREATE TABLE accounts (
    account_id uuid PRIMARY KEY,
    state text NOT NULL CHECK (state IN ('active', 'deletion_pending', 'deleted'))
);

CREATE TABLE account_identities (
    issuer text NOT NULL,
    subject text NOT NULL,
    account_id uuid NOT NULL REFERENCES accounts,
    verified_email text,
    PRIMARY KEY (issuer, subject)
);

CREATE TABLE devices (
    device_id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts,
    label text,
    UNIQUE (account_id, device_id)
);

CREATE TABLE app_sessions (
    session_id uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    device_id uuid NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    FOREIGN KEY (account_id, device_id) REFERENCES devices (account_id, device_id)
);

CREATE TABLE push_registrations (
    registration_id uuid PRIMARY KEY,
    device_id uuid NOT NULL REFERENCES devices,
    provider text NOT NULL,
    token text NOT NULL,
    disabled_at timestamptz,
    UNIQUE (provider, token)
);

CREATE TABLE households (
    household_id uuid PRIMARY KEY REFERENCES sync_households,
    name text NOT NULL CHECK (btrim(name) <> ''),
    state text NOT NULL CHECK (state IN ('active', 'deleted', 'purged'))
);

CREATE TABLE household_memberships (
    household_id uuid NOT NULL REFERENCES households,
    membership_id uuid NOT NULL,
    account_id uuid NOT NULL REFERENCES accounts,
    display_name text NOT NULL,
    normalized_name text NOT NULL,
    role text NOT NULL CHECK (role IN ('owner', 'member')),
    revoked_at timestamptz,
    PRIMARY KEY (household_id, membership_id),
    UNIQUE (household_id, membership_id, account_id)
);

CREATE UNIQUE INDEX household_active_owner ON household_memberships (household_id)
    WHERE role = 'owner' AND revoked_at IS NULL;
CREATE UNIQUE INDEX household_active_member ON household_memberships (household_id, account_id)
    WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX household_active_display_name ON household_memberships (household_id, normalized_name)
    WHERE revoked_at IS NULL;

CREATE TABLE household_membership_grants (
    household_id uuid NOT NULL,
    grant_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    account_id uuid NOT NULL,
    issued_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    PRIMARY KEY (household_id, grant_id),
    UNIQUE (household_id, grant_id, account_id),
    FOREIGN KEY (household_id, membership_id, account_id)
        REFERENCES household_memberships (household_id, membership_id, account_id)
);

CREATE UNIQUE INDEX household_active_membership_grant
    ON household_membership_grants (household_id, membership_id) WHERE revoked_at IS NULL;

CREATE TABLE household_invitations (
    household_id uuid NOT NULL,
    invitation_id uuid NOT NULL,
    inviter_id uuid NOT NULL,
    token_hash bytea NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    revoked_at timestamptz,
    PRIMARY KEY (household_id, invitation_id),
    FOREIGN KEY (household_id, inviter_id) REFERENCES household_memberships,
    CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);

CREATE TABLE units (
    household_id uuid NOT NULL REFERENCES households,
    unit_id uuid NOT NULL,
    name text NOT NULL,
    normalized_name text NOT NULL,
    quantity_mode text NOT NULL CHECK (quantity_mode IN ('count', 'decimal')),
    dimension text,
    scale_to_base numeric CHECK (scale_to_base > 0 AND scale_to_base < 'Infinity'::numeric),
    retired_at timestamptz,
    PRIMARY KEY (household_id, unit_id),
    CHECK ((dimension IS NULL) = (scale_to_base IS NULL))
);

CREATE UNIQUE INDEX unit_active_name ON units (household_id, normalized_name) WHERE retired_at IS NULL;

CREATE TABLE products (
    household_id uuid NOT NULL REFERENCES households,
    product_id uuid NOT NULL,
    name text NOT NULL,
    normalized_name text NOT NULL,
    default_unit_id uuid,
    retired_at timestamptz,
    PRIMARY KEY (household_id, product_id),
    FOREIGN KEY (household_id, default_unit_id) REFERENCES units
);

CREATE UNIQUE INDEX product_active_name ON products (household_id, normalized_name) WHERE retired_at IS NULL;

CREATE TABLE shopping_lists (
    household_id uuid NOT NULL REFERENCES households,
    list_id uuid NOT NULL,
    name text NOT NULL,
    normalized_name text,
    state text NOT NULL CHECK (state IN ('active', 'deleted', 'purged')),
    PRIMARY KEY (household_id, list_id)
);

CREATE UNIQUE INDEX shopping_list_active_name ON shopping_lists (household_id, normalized_name)
    WHERE state = 'active' AND normalized_name IS NOT NULL;

CREATE TABLE demands (
    household_id uuid NOT NULL,
    demand_id uuid NOT NULL,
    list_id uuid NOT NULL,
    product_id uuid NOT NULL,
    unit_id uuid,
    generation_id uuid NOT NULL,
    requested_milli bigint NOT NULL CHECK (requested_milli BETWEEN 1 AND 1000000000),
    assignee_id uuid,
    note text,
    state text NOT NULL CHECK (state IN ('active', 'completed', 'deleted', 'purged')),
    PRIMARY KEY (household_id, demand_id),
    FOREIGN KEY (household_id, list_id) REFERENCES shopping_lists,
    FOREIGN KEY (household_id, product_id) REFERENCES products,
    FOREIGN KEY (household_id, unit_id) REFERENCES units,
    FOREIGN KEY (household_id, assignee_id) REFERENCES household_memberships,
    CHECK (unit_id IS NOT NULL OR requested_milli % 1000 = 0)
);

CREATE TABLE demand_contributions (
    household_id uuid NOT NULL,
    contribution_id uuid NOT NULL,
    demand_id uuid NOT NULL,
    author_id uuid NOT NULL,
    requested_milli bigint NOT NULL CHECK (requested_milli BETWEEN 1 AND 1000000000),
    PRIMARY KEY (household_id, contribution_id),
    FOREIGN KEY (household_id, demand_id) REFERENCES demands,
    FOREIGN KEY (household_id, author_id) REFERENCES household_memberships
);

CREATE TABLE household_operations (
    household_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    grant_id uuid NOT NULL,
    account_id uuid NOT NULL,
    device_id uuid NOT NULL,
    device_sequence bigint NOT NULL CHECK (device_sequence > 0),
    kind text NOT NULL CHECK (btrim(kind) <> ''),
    request jsonb NOT NULL CHECK (jsonb_typeof(request) = 'object'),
    outcome jsonb NOT NULL CHECK (jsonb_typeof(outcome) = 'object'),
    PRIMARY KEY (household_id, operation_id),
    UNIQUE (household_id, device_id, device_sequence),
    FOREIGN KEY (household_id, grant_id, account_id) REFERENCES household_membership_grants (household_id, grant_id, account_id),
    FOREIGN KEY (account_id, device_id) REFERENCES devices (account_id, device_id)
);

CREATE TABLE household_operation_dependencies (
    household_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    dependency_id uuid NOT NULL,
    PRIMARY KEY (household_id, operation_id, dependency_id),
    FOREIGN KEY (household_id, operation_id) REFERENCES household_operations,
    FOREIGN KEY (household_id, dependency_id) REFERENCES household_operations,
    CHECK (operation_id <> dependency_id)
);

CREATE TABLE purchase_corrections (
    household_id uuid NOT NULL,
    correction_id uuid NOT NULL,
    purchase_id uuid NOT NULL,
    quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 1000000000),
    PRIMARY KEY (household_id, correction_id),
    FOREIGN KEY (household_id, correction_id) REFERENCES household_operations,
    FOREIGN KEY (household_id, purchase_id) REFERENCES sync_purchases
);

CREATE TABLE field_candidates (
    household_id uuid NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    field_name text NOT NULL,
    operation_id uuid NOT NULL,
    value jsonb NOT NULL,
    PRIMARY KEY (household_id, entity_type, entity_id, field_name, operation_id),
    FOREIGN KEY (household_id, operation_id) REFERENCES household_operations
);

CREATE TABLE product_aliases (
    household_id uuid NOT NULL,
    source_id uuid NOT NULL,
    target_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    PRIMARY KEY (household_id, source_id),
    FOREIGN KEY (household_id, source_id) REFERENCES products,
    FOREIGN KEY (household_id, target_id) REFERENCES products,
    FOREIGN KEY (household_id, operation_id) REFERENCES household_operations,
    CHECK (source_id <> target_id)
);

CREATE TABLE unit_aliases (
    household_id uuid NOT NULL,
    source_id uuid NOT NULL,
    target_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    PRIMARY KEY (household_id, source_id),
    FOREIGN KEY (household_id, source_id) REFERENCES units,
    FOREIGN KEY (household_id, target_id) REFERENCES units,
    FOREIGN KEY (household_id, operation_id) REFERENCES household_operations,
    CHECK (source_id <> target_id)
);

CREATE TABLE demand_aliases (
    household_id uuid NOT NULL,
    source_id uuid NOT NULL,
    target_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    PRIMARY KEY (household_id, source_id),
    FOREIGN KEY (household_id, source_id) REFERENCES demands,
    FOREIGN KEY (household_id, target_id) REFERENCES demands,
    FOREIGN KEY (household_id, operation_id) REFERENCES household_operations,
    CHECK (source_id <> target_id)
);

CREATE TABLE conflicts (
    household_id uuid NOT NULL REFERENCES households,
    conflict_id uuid NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    field_name text NOT NULL,
    PRIMARY KEY (household_id, conflict_id)
);

CREATE TABLE conflict_revisions (
    household_id uuid NOT NULL,
    conflict_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    common_value jsonb NOT NULL,
    policy text NOT NULL,
    resolution_operation_id uuid,
    PRIMARY KEY (household_id, conflict_id, revision),
    FOREIGN KEY (household_id, conflict_id) REFERENCES conflicts,
    FOREIGN KEY (household_id, resolution_operation_id) REFERENCES household_operations
);

CREATE TABLE conflict_revision_candidates (
    household_id uuid NOT NULL,
    conflict_id uuid NOT NULL,
    revision bigint NOT NULL,
    operation_id uuid NOT NULL,
    value jsonb NOT NULL,
    PRIMARY KEY (household_id, conflict_id, revision, operation_id),
    FOREIGN KEY (household_id, conflict_id, revision) REFERENCES conflict_revisions,
    FOREIGN KEY (household_id, operation_id) REFERENCES household_operations
);

CREATE TABLE notifications (
    notification_id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts,
    household_id uuid REFERENCES households,
    kind text NOT NULL,
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz
);

CREATE TABLE notification_deliveries (
    notification_id uuid NOT NULL REFERENCES notifications,
    registration_id uuid NOT NULL REFERENCES push_registrations,
    state text NOT NULL CHECK (state IN ('pending', 'sent', 'failed')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (notification_id, registration_id)
);

CREATE TABLE household_changes (
    household_id uuid NOT NULL,
    sequence bigint NOT NULL CHECK (sequence > 0),
    operation_id uuid NOT NULL,
    effect_index integer NOT NULL CHECK (effect_index >= 0),
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    kind text NOT NULL,
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    PRIMARY KEY (household_id, sequence),
    UNIQUE (household_id, operation_id, effect_index),
    FOREIGN KEY (household_id, operation_id) REFERENCES household_operations
);

CREATE TRIGGER household_changes_immutable
BEFORE UPDATE ON household_changes FOR EACH ROW
EXECUTE FUNCTION sync_purchase_prevent_rewrite();

CREATE VIEW household_change_feed AS
SELECT household_id, sequence, operation_id, entity_type, entity_id, kind, payload
FROM household_changes
UNION ALL
SELECT household_id, sequence, operation_id, 'purchase', purchase_id, kind,
       payload || jsonb_build_object('actor_id', actor_id)
FROM sync_purchase_feed;

CREATE TABLE sync_checkpoints (
    checkpoint_id uuid PRIMARY KEY,
    household_id uuid NOT NULL,
    grant_id uuid NOT NULL,
    account_id uuid NOT NULL,
    device_id uuid NOT NULL,
    feed_position bigint NOT NULL CHECK (feed_position >= 0),
    FOREIGN KEY (household_id, grant_id, account_id) REFERENCES household_membership_grants (household_id, grant_id, account_id),
    FOREIGN KEY (account_id, device_id) REFERENCES devices (account_id, device_id)
);

CREATE TABLE sync_snapshot_manifests (
    snapshot_id uuid PRIMARY KEY,
    checkpoint_id uuid NOT NULL REFERENCES sync_checkpoints,
    expires_at timestamptz NOT NULL
);

CREATE TABLE purge_markers (
    household_id uuid NOT NULL REFERENCES households,
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    purged_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (household_id, entity_type, entity_id)
);

ALTER TABLE sync_purchase_grants
    ADD FOREIGN KEY (household_id, grant_id, actor_id) REFERENCES household_membership_grants (household_id, grant_id, account_id),
    ADD FOREIGN KEY (actor_id, device_id) REFERENCES devices (account_id, device_id);

ALTER TABLE sync_purchases
    ADD FOREIGN KEY (household_id, demand_id) REFERENCES demands;

CREATE OR REPLACE VIEW sync_active_purchase_grants AS
SELECT binding.household_id, binding.grant_id, binding.actor_id, binding.device_id, binding.revoked_at
FROM sync_purchase_grants AS binding
JOIN household_membership_grants AS grant_record
    ON grant_record.household_id = binding.household_id AND grant_record.grant_id = binding.grant_id
JOIN household_memberships AS member
    ON member.household_id = grant_record.household_id AND member.membership_id = grant_record.membership_id
JOIN households AS household ON household.household_id = binding.household_id
JOIN accounts AS account ON account.account_id = binding.actor_id
WHERE grant_record.revoked_at IS NULL AND member.revoked_at IS NULL
  AND household.state = 'active' AND account.state = 'active';

COMMIT;
