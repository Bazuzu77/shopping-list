# Purchase sync schema

```mermaid
erDiagram
    sync_households ||--o{ sync_purchase_grants : authorizes
    sync_households ||--o{ sync_purchase_operations : scopes
    sync_purchase_operations ||--o| sync_purchases : records
    sync_purchase_operations ||--o| sync_purchase_changes : produces
    sync_purchases ||--o{ sync_purchase_changes : appears_in
```

| Marker | Meaning |
| --- | --- |
| `\|\|` | Exactly one |
| `o\|` | Zero or one |
| `o{` | Zero or many |

- A grant identifies a household member and device. The write transaction checks the active grant before looking up an operation receipt.
- An operation receipt binds the request and outcome to an actor, grant, device and target purchase. Only an applied record operation can create a purchase. Only an applied operation can produce a feed entry.
- A purchase preserves its original quantity and unit and product snapshots. Its effective undo is a separate feed entry. The database allows at most one record event and one undo event per purchase.
- The feed view returns ordered record and undo events. A phone reading an earlier page sees the purchase independently of a later undo.
