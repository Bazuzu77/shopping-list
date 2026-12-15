# Database tables through a shopping trip

Alice and Ben use two iPhones in one household. They set up a list, buy milk, undo a purchase, and deal with a few collaboration cases.

IDs such as `home` and `milk-weekend` stand in for UUIDs. The tables show the columns that explain each step. Example times are written in plain language. The later collaboration cases show additional snapshots of the same ongoing story.

## Alice signs in and invites Ben

### `accounts`

The app gives Alice and Ben stable accounts when they join.

| Account | State |
| --- | --- |
| alice | active |
| ben | active |

### `account_identities`

Each sign-in provider identifies the same person on later visits, even if their email changes.

| Issuer | Subject | Account | Verified email |
| --- | --- | --- | --- |
| example-idp | subject-17 | alice | alice@example.com |
| example-idp | subject-32 | ben | ben@example.com |

### `devices`

Alice and Ben register their iPhones.

| Device | Account | Label |
| --- | --- | --- |
| phone-a | alice | Alice’s iPhone |
| phone-b | ben | Ben’s iPhone |

### `app_sessions`

A session lets each signed-in iPhone act for its account until it expires or is revoked.

| Session | Account | Device | Expires |
| --- | --- | --- | --- |
| session-a | alice | phone-a | Tomorrow |
| session-b | ben | phone-b | Tomorrow |

### `push_registrations`

Alice’s iPhone registers to receive private alerts.

| Registration | Device | Provider | Token |
| --- | --- | --- | --- |
| push-a | phone-a | Expo | example-token |

### `households`

Alice creates a household called Home.

| Household | Name | State |
| --- | --- | --- |
| home | Home | active |

### `sync_households`

Home keeps a counter for its ordered change stream. The example below shows its value after the purchase and undo.

| Household | Latest sequence |
| --- | --- |
| home | 2 |

### `household_memberships`

Alice owns Home. Ben becomes a member after accepting her invitation.

| Household | Membership | Account | Display name | Role |
| --- | --- | --- | --- | --- |
| home | member-a | alice | Alice | owner |
| home | member-b | ben | Ben | member |

### `household_invitations`

Alice sends Ben a one-time invitation. The database remembers the hash and when Ben used it.

| Invitation | Household | Inviter | Token hash | Used |
| --- | --- | --- | --- | --- |
| invite-b | home | member-a | hash-of-link | Saturday 09:00 |

### `household_membership_grants`

The server issues each member a grant for this period of access to Home.

| Household | Grant | Membership | Account | Revoked |
| --- | --- | --- | --- | --- |
| home | grant-a | member-a | alice | — |
| home | grant-b | member-b | ben | — |

### `sync_purchase_grants`

The purchase endpoint binds each household grant to the corresponding iPhone.

| Household | Grant | Actor | Device |
| --- | --- | --- | --- |
| home | grant-a | alice | phone-a |
| home | grant-b | ben | phone-b |

### `sync_active_purchase_grants`

This database view shows which bindings the purchase transaction can use. Removing Ben from Home removes his binding from the active result.

| Household | Grant | Actor | Device |
| --- | --- | --- | --- |
| home | grant-a | alice | phone-a |
| home | grant-b | ben | phone-b |

## Alice sets up the shopping list

### `units`

Alice chooses cartons, a whole-number unit. Home also has a decimal unit for items bought by weight.

| Household | Unit | Name | Quantity mode |
| --- | --- | --- | --- |
| home | carton | carton | count |
| home | kg | kilogram | decimal |

### `products`

Alice adds milk to the catalog with carton as the suggested unit.

| Household | Product | Name | Default unit |
| --- | --- | --- | --- |
| home | milk | Milk | carton |

### `shopping_lists`

Alice creates the Weekend list.

| Household | List | Name | State |
| --- | --- | --- | --- |
| home | weekend | Weekend | active |

### `demands`

Alice adds two cartons of milk to Weekend and assigns them to Ben. The generation identifies this occurrence of the request.

| Household | Demand | List | Product | Unit | Requested thousandths | Assignee |
| --- | --- | --- | --- | --- | --- | --- |
| home | milk-weekend | weekend | milk | carton | 2000 | member-b |

### `household_operations`

Alice’s add request and her later assignment are recorded as separate operations.

| Household | Operation | Actor | Kind | Result |
| --- | --- | --- | --- | --- |
| home | add-milk | alice | demand.add | accepted |
| home | assign-milk | alice | demand.assign | accepted |

### `household_operation_dependencies`

The assignment refers to the earlier addition so it can be processed after the list item exists.

| Household | Operation | Depends on |
| --- | --- | --- |
| home | assign-milk | add-milk |

### `demand_contributions`

The original addition stays attributable to Alice, even if two list items are eventually combined.

| Household | Contribution | Demand | Author | Requested thousandths |
| --- | --- | --- | --- | --- |
| home | add-milk | milk-weekend | member-a | 2000 |

## Ben buys milk and undoes the purchase

### `sync_purchase_operations`

Ben records one carton, then undoes it. A retry of either request returns its saved receipt.

| Household | Operation | Kind | Target purchase | Actor | Outcome |
| --- | --- | --- | --- | --- | --- |
| home | buy-b | purchase.record | buy-b | ben | applied |
| home | undo-b | purchase.undo | buy-b | ben | applied |

### `sync_purchases`

The original purchase keeps its quantity and the names of the product and unit as they were when Ben bought it.

| Household | Purchase | Demand | Quantity thousandths | Product snapshot | Unit snapshot |
| --- | --- | --- | --- | --- | --- |
| home | buy-b | milk-weekend | 1000 | Milk | carton |

### `sync_purchase_changes`

The server assigns two change numbers, one for the purchase and one for the undo.

| Household | Sequence | Operation | Purchase | Kind |
| --- | --- | --- | --- | --- |
| home | 1 | buy-b | buy-b | purchase.record |
| home | 2 | undo-b | buy-b | purchase.undo |

### `sync_purchase_feed`

Alice’s iPhone reads the purchase first and the undo second. The earlier purchase entry keeps the same meaning on every read.

| Sequence | Kind | Purchase | Actor | Payload summary |
| --- | --- | --- | --- | --- |
| 1 | purchase.record | buy-b | ben | 1 carton of Milk |
| 2 | purchase.undo | buy-b | ben | Target purchase buy-b |

### `purchase_corrections`

In an alternative branch of the journey, before any undo, Alice corrects Ben’s purchase from one to two cartons. Ben remains the original buyer.

| Household | Correction operation | Original purchase | Corrected thousandths |
| --- | --- | --- | --- |
| home | correct-b | buy-b | 2000 |

## Both shoppers edit the same list

### `field_candidates`

Alice chooses herself as buyer while Ben chooses himself. The server keeps both proposed values for the same field.

| Household | Entity | Field | Operation | Value |
| --- | --- | --- | --- | --- |
| home | milk-weekend | assignee | choose-alice | member-a |
| home | milk-weekend | assignee | choose-ben | member-b |

### `conflicts`

The app marks the milk item as needing a buyer choice.

| Household | Conflict | Entity | Field |
| --- | --- | --- | --- |
| home | buyer-choice | milk-weekend | assignee |

### `conflict_revisions`

The server records the first version of the choice; Alice later resolves that revision.

| Household | Conflict | Revision | Previous value | Policy | Resolution |
| --- | --- | --- | --- | --- | --- |
| home | buyer-choice | 1 | member-b | manual choice | resolve-buyer |

### `conflict_revision_candidates`

When Alice opens the choice, the app can show exactly which two proposals were presented.

| Household | Conflict | Revision | Operation | Proposed value |
| --- | --- | --- | --- | --- |
| home | buyer-choice | 1 | choose-alice | member-a |
| home | buyer-choice | 1 | choose-ben | member-b |

### `notifications`

The app sends a private notice to each affected shopper.

| Notice | Recipient | Household | Kind | Read |
| --- | --- | --- | --- | --- |
| notice-a | alice | home | buyer choice needed | Yes |
| notice-b | ben | home | buyer choice needed | No |

### `notification_deliveries`

Alice’s push delivery is queued and can be retried if the provider is unavailable.

| Notice | Registration | State | Attempts |
| --- | --- | --- | --- |
| notice-a | push-a | pending | 1 |

## They tidy duplicates and an old phone catches up

### `product_aliases`

Alice confirms that a duplicate Milk catalog entry should refer to the existing Milk product.

| Household | Original product | Canonical product | Operation |
| --- | --- | --- | --- |
| home | milk-copy | milk | merge-products |

### `unit_aliases`

Ben confirms that a duplicate carton unit means the same measure and scale.

| Household | Original unit | Canonical unit | Operation |
| --- | --- | --- | --- |
| home | carton-copy | carton | merge-units |

### `demand_aliases`

The shoppers confirm that two requests belong to the same shopping trip. Older references can still find the surviving request.

| Household | Original demand | Canonical demand | Operation |
| --- | --- | --- | --- |
| home | milk-copy-demand | milk-weekend | merge-demands |

### `sync_checkpoints`

Alice’s iPhone records how far it caught up under its current grant.

| Checkpoint | Household | Grant | Device | Feed position |
| --- | --- | --- | --- | --- |
| cursor-a | home | grant-a | phone-a | 2 |

### `sync_snapshot_manifests`

When Alice’s old cursor is too old for incremental history, the server supplies a fresh snapshot boundary.

| Snapshot | Checkpoint | Expires |
| --- | --- | --- |
| reset-a | cursor-a | Tomorrow |

### `purge_markers`

A separate old list has been permanently removed. Its marker prevents a late offline edit from bringing it back.

| Household | Entity type | Entity | Purged |
| --- | --- | --- | --- |
| home | shopping_list | old-weekend | Last Friday |

### `household_changes`

When Alice adds eggs later, the list update is recorded as its own event. Domain writers must allocate the sequence under the same household lock as the purchase writer.

| Household | Sequence | Operation | Entity | Kind | Payload summary |
| --- | --- | --- | --- | --- | --- |
| home | 3 | add-eggs | eggs-weekend | demand.add | Add six eggs |

### `household_change_feed`

Ben can catch up from a single ordered stream, whether the next event is a purchase change or a list edit.

| Sequence | Entity type | Entity | Kind |
| --- | --- | --- | --- |
| 2 | purchase | buy-b | purchase.undo |
| 3 | demand | eggs-weekend | demand.add |

## What is wired up

The purchase and undo write transaction uses the purchase-specific tables. The broader domain migration defines storage for catalog, lists, conflicts, notifications, and recovery. Their Go handlers and shared change-feed writers remain implementation work. The shopping-list item and access records are already required for a purchase on the combined schema.

[Purchase schema diagram](purchase-sync-schema.md) · [Sync design](sync-data-design.md)
