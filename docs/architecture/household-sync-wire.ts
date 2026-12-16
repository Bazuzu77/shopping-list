/** Normative JSON shapes for the proposed household v2 API. Every property is required. */
type ID = string; // Lowercase UUID
type Positive = string; // Decimal integer >= 1, no sign or leading zeros
type Head = Positive | "0";
type Quantity = Positive; // Thousandths of the selected unit
type Cursor = string;
type Ref<T extends string = string> = { type: T; id: ID };
type Policy = "larger" | "smaller" | "ask";
type Mode = "whole" | "decimal";
type Choice = { candidate_id: ID } | { name: string } | { merge_into: ID } | { keep_separate: true };
type Named = { name: string };
type Unit = { unit_id: ID | null };
type Amount = { quantity_milli: Quantity };
type Buyer = { membership_id: ID | null };
type Purchase = Unit & Amount & { demand_id: ID; product_name: string; unit_name: string | null };
type Addition = Unit & Amount & Buyer & {
  list_id: ID; product_id: ID; generation_id: ID; observed_completed_generation_ids: ID[];
};
type Empty = Record<string, never>;

// Each key binds the operation kind to its allowed target type and payload.
type Commands = {
  "household.policy.set": ["household", { policy: Policy }];
  "membership.rename": ["membership", Named];
  "list.create": ["list", Named]; "list.rename": ["list", Named];
  "list.delete": ["list", Empty]; "list.restore": ["list", Empty];
  "product.create": ["product", Named & { default_unit_id: ID | null }];
  "product.rename": ["product", Named]; "product.default.set": ["product", Unit];
  "product.retire": ["product", Empty]; "product.restore": ["product", Empty];
  "unit.create": ["unit", Named & { mode: Mode }]; "unit.rename": ["unit", Named];
  "unit.retire": ["unit", Empty]; "unit.restore": ["unit", Empty];
  "unit.merge": ["unit", { into_id: ID; confirmed_same_measure_and_scale: true }];
  "demand.add": ["demand", Addition]; "demand.quantity.set": ["demand", Amount];
  "demand.assign": ["demand", Buyer]; "demand.unit.set": ["demand", Unit];
  "demand.note.set": ["demand", { text: string | null }];
  "demand.delete": ["demand", Empty]; "demand.restore": ["demand", Empty];
  "purchase.record": ["purchase", Purchase]; "purchase.undo": ["purchase", Empty];
  "purchase.correct": ["purchase", Amount];
  "conflict.resolve": ["conflict", { revision: Positive; candidate_ids: ID[]; choice: Choice }];
};
export type Operation = {
  [K in keyof Commands]: {
    operation_id: ID; membership_grant_id: ID; device_sequence: Positive;
    base_checkpoint: Cursor | null; depends_on: ID[]; observed_field_heads: ID[];
    target: Ref<Commands[K][0]>; kind: K; payload: Commands[K][1];
  }
}[keyof Commands];

type Visibility = { deleted: boolean; defeated_delete_ids: ID[] };
type Catalog = Named & { retired: boolean; needs_name: boolean };
type Values = {
  household: Named & { policy: Policy };
  membership: Named & { active: boolean };
  list: Named & Visibility & { needs_name: boolean };
  product: Catalog & { default_unit_id: ID | null };
  unit: Catalog & { mode: Mode };
  demand: Unit & Buyer & Visibility & { list_id: ID; product_id: ID; generation_id: ID; notes: string[] };
  demand_quantity: Amount;
  contribution: Addition & { demand_id: ID; actor_id: ID };
  purchase: Purchase & { actor_id: ID; undone: boolean };
  correction: Purchase & { actor_id: ID; failed_dependency_id: ID; state: "needs_correction" };
  alias: { entity_type: "unit" | "demand" | "product"; canonical_id: ID };
  conflict: { target: Ref; field: string; revision: Positive; candidate_ids: ID[]; base_heads: ID[];
    policy: Policy | null; successor_of: ID | null; resolution: Choice | null };
  candidate: { target: Ref; field: string; operation: Operation; actor_id: ID };
  purge: { target: Ref };
};
// heads maps each editable field to its causal frontier. demand_quantity has a single field.
export type Upsert = {
  [K in keyof Values]: Ref<K> & { action: "upsert"; value: Values[K] & {
    heads: K extends "demand_quantity" ? ID[] : Record<string, ID[]>
  } }
}[keyof Values];
export type Removal = Ref<keyof Values> & { action: "remove" };
export type Changes = { changes: { sequence: Positive; operation_ids: ID[]; records: (Upsert | Removal)[] }[];
  cursor: Cursor; has_more: boolean };
export type Snapshot = { token: string; head_cursor: Cursor; head_sequence: Head; records: Upsert[]; next_page: string | null };
export type Result =
  | { operation_id: ID; status: "accepted"; result_ids: ID[] }
  | { operation_id: ID; status: "dependency_pending"; missing_ids: ID[] }
  | { operation_id: ID; status: "rejected"; reason: string; result_ids: ID[] };
export type Receipt =
  | (Extract<Result, {status:"accepted"}> & {sequence: Positive})
  | (Extract<Result, {status:"rejected"}> & {sequence: null})
  | {operation_id: ID; status: "unknown"};
