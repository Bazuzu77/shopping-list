import { decode, encode } from '../domain/codec';
import type { LocalOperation, LocalState } from '../domain/types';
import type { SqlConnection, SqlDatabase } from './database';

export type PurchaseSession = {
  apiOrigin: string;
  bearer: string;
  accountId: string;
  householdId: string;
  deviceId: string;
  grantId: string;
};
type Entry = {
  sequence: number;
  entity_type: string;
  entity_id: string;
  kind: string;
  payload: {actor_id:string; demand_id:string; quantity_milli:number; unit_id:string|null; product_name:string};
};
type Page = {changes:Entry[]; cursor:string; has_more:boolean};
type Snapshot = {records:Entry[]; token:string; head_cursor:string; next_page:string|null};

async function position(tx: SqlConnection, key: string) {
  return (await tx.getFirstAsync<{value:string}>('SELECT value FROM metadata WHERE key=?',[key]))?.value ?? '';
}

function apply(purchases: LocalState['purchases'], entry: Entry) {
  const id = entry.entity_id;
  if (entry.entity_type !== 'purchase') throw new Error('Unsupported sync record.');
  if (entry.kind === 'purchase.undo') {
    if (!purchases[id]) throw new Error('Undo has no recorded purchase.');
    purchases[id] = {...purchases[id]!, reversed:true};
    return;
  }
  const p = entry.payload;
  if (entry.kind !== 'purchase.record' || !Number.isSafeInteger(p.quantity_milli) || p.quantity_milli <= 0)
    throw new Error('Invalid purchase record.');
  purchases[id] = {id, demandId:p.demand_id, purchaserId:p.actor_id, unitId:p.unit_id,
    productName:p.product_name, quantityMilli:BigInt(p.quantity_milli), reversed:false};
}

export async function recoverPurchases(db:SqlDatabase, session:PurchaseSession, checkAccess:()=>void) {
  const key = 'purchaseCursor:' + JSON.stringify([session.deviceId,session.grantId]);
  let cursor = await position(db,key);
  const base = new URL('/v1/households/'+encodeURIComponent(session.householdId)+'/sync/',session.apiOrigin);
  const request = async (path:string) => {
    checkAccess();
    const response = await fetch(new URL(path,base).href,{headers:{Authorization:'Bearer '+session.bearer}});
    if (!response.ok && response.status !== 410) throw new Error('Purchase sync returned HTTP '+response.status);
    return response;
  };
  async function install(records:Entry[], next:string, reset:boolean) {
    await db.withExclusiveTransactionAsync(async tx=>{
      checkAccess();
      if (await position(tx,key) !== cursor) throw new Error('Another sync advanced the checkpoint. Retry.');
      const load = async (sql:string) => decode<LocalState>((await tx.getFirstAsync<{payload:string}>(sql))!.payload);
      const committed = await load('SELECT payload FROM committed_state WHERE id=1');
      const visible = await load('SELECT payload FROM optimistic_state WHERE id=1');
      if (committed.accountId !== session.accountId || committed.householdId !== session.householdId)
        throw new Error('Session and saved household differ.');
      if (reset) committed.purchases = {};
      for (const record of records) apply(committed.purchases,record);
      const optimistic = {...committed.purchases};
      const pending = await tx.getAllAsync<{payload:string}>('SELECT payload FROM outbox ORDER BY device_sequence');
      for (const row of pending) {
        const op = decode<LocalOperation>(row.payload);
        if (op.memberGrantId !== session.grantId || op.deviceId !== session.deviceId) continue;
        const cmd = op.command;
        if (cmd.kind === 'purchase.add' && !optimistic[cmd.purchaseId] && visible.purchases[cmd.purchaseId])
          optimistic[cmd.purchaseId] = visible.purchases[cmd.purchaseId]!;
        if (cmd.kind === 'purchase.reverse' && optimistic[cmd.purchaseId])
          optimistic[cmd.purchaseId] = {...optimistic[cmd.purchaseId]!,reversed:true};
      }
      visible.purchases = optimistic;
      await tx.runAsync('UPDATE committed_state SET payload=? WHERE id=1',[encode(committed)]);
      await tx.runAsync('UPDATE optimistic_state SET payload=? WHERE id=1',[encode(visible)]);
      await tx.runAsync('INSERT OR REPLACE INTO metadata(key,value) VALUES (?,?)',[key,next]);
      checkAccess();
    });
    cursor = next;
  }
  for (;;) {
    const response = await request('changes'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
    if (response.status !== 410) {
      const page:Page = await response.json();
      await install(page.changes,page.cursor,false);
      if (!page.has_more) return;
      continue;
    }
    const records:Entry[] = [];
    let path = 'snapshot';
    let token:string|undefined, head:string|undefined;
    for (;;) {
      const part = await request(path);
      if (part.status === 410) break; // Discard staged pages and bootstrap again.
      const page:Snapshot = await part.json();
      if (token && (page.token !== token || page.head_cursor !== head)) throw new Error('Snapshot boundary changed.');
      token = page.token;
      head = page.head_cursor;
      records.push(...page.records);
      if (page.next_page === null) {
        await install(records,head,true);
        break;
      }
      path = 'snapshot?token='+encodeURIComponent(token)+'&page='+encodeURIComponent(page.next_page);
    }
  }
}
