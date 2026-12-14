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

function purchasePath(id:string) {
  return `$.purchases.${JSON.stringify(id)}`;
}

async function position(tx: SqlConnection, key: string) {
  return (await tx.getFirstAsync<{value:string}>('SELECT value FROM metadata WHERE key=?',[key]))?.value ?? '';
}

function purchaseRecord(entry: Entry): LocalState['purchases'][string] {
  if (entry.entity_type !== 'purchase') throw new Error('Unsupported sync record.');
  const p = entry.payload;
  if (entry.kind !== 'purchase.record' || !Number.isSafeInteger(p.quantity_milli) || p.quantity_milli <= 0)
    throw new Error('Invalid purchase record.');
  return {id:entry.entity_id, demandId:p.demand_id, purchaserId:p.actor_id, unitId:p.unit_id,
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
  // Look up immutable server receipts before pulling. A later page may be needed
  // before the accepted effect is visible locally.
  type Receipt = {operation_id:string; purchase_id:string; kind:string; outcome:string;
    request:{demand_id?:string; quantity_milli?:number; unit_id?:string|null}};
  const confirmed = new Map<string,Receipt>();
  const queued = await db.getAllAsync<{payload:string}>('SELECT payload FROM pending_outbox ORDER BY device_sequence');
  const purchases = queued.map(row=>decode<LocalOperation>(row.payload)).filter(op=>
    op.accountId===session.accountId && op.householdId===session.householdId &&
    op.deviceId===session.deviceId && op.memberGrantId===session.grantId &&
    (op.command.kind==='purchase.add' || op.command.kind==='purchase.reverse'));
  for (let i=0;i<purchases.length;i+=100) {
    const batch = purchases.slice(i,i+100);
    const wireId = (op:LocalOperation)=>op.command.kind==='purchase.add'?op.command.purchaseId:op.id;
    const query = batch.map(op=>'id='+encodeURIComponent(wireId(op))).join('&');
    const response = await request('receipts?grant='+encodeURIComponent(session.grantId)+'&'+query);
    if (!response.ok) throw new Error('Could not read purchase receipts.');
    const {receipts}:{receipts:Receipt[]} = await response.json();
    for (const op of batch) {
      const receipt = receipts.find(r=>r.operation_id===wireId(op));
      const cmd = op.command;
      if (!receipt || (cmd.kind!=='purchase.add' && cmd.kind!=='purchase.reverse') ||
          receipt.purchase_id!==cmd.purchaseId) continue;
      if (cmd.kind==='purchase.reverse' && receipt.kind==='purchase.undo' &&
          (receipt.outcome==='applied' || receipt.outcome==='already_undone')) confirmed.set(op.id,receipt);
      if (cmd.kind==='purchase.add' && receipt.kind==='purchase.record' && receipt.outcome==='applied' &&
          receipt.request.demand_id===cmd.demandId && receipt.request.quantity_milli===Number(cmd.quantityMilli) &&
          (receipt.request.unit_id??null)===cmd.unitId) confirmed.set(op.id,receipt);
    }
  }

  async function stage(page:Snapshot, first:boolean) {
    await db.withExclusiveTransactionAsync(async tx=>{
      checkAccess();
      if (first) {
        await tx.runAsync('DELETE FROM staged_purchases WHERE scope=?',[key]);
        await tx.runAsync('INSERT OR REPLACE INTO purchase_stage(scope,token) VALUES (?,?)',[key,page.token]);
      }
      const owner=await tx.getFirstAsync<{token:string}>('SELECT token FROM purchase_stage WHERE scope=?',[key]);
      if (owner?.token!==page.token) throw new Error('Another snapshot has started. Retry.');
      for (const record of page.records) {
        if (record.entity_type==='purchase' && record.kind==='purchase.undo') {
          const row=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM staged_purchases WHERE scope=? AND purchase_id=?',[key,record.entity_id]);
          if (!row) throw new Error('Undo has no staged purchase.');
          await tx.runAsync("UPDATE staged_purchases SET payload=json_set(payload,'$.reversed',json('true')) WHERE scope=? AND purchase_id=?",[key,record.entity_id]);
        } else {
          const purchase=purchaseRecord(record);
          await tx.runAsync('INSERT INTO staged_purchases(scope,purchase_id,payload) VALUES (?,?,?)',[key,record.entity_id,encode(purchase)]);
        }
      }
      checkAccess();
    });
  }
  async function install(records:Entry[], next:string, snapshotToken?:string) {
    await db.withExclusiveTransactionAsync(async tx=>{
      checkAccess();
      if (await position(tx,key) !== cursor) throw new Error('Another sync advanced the checkpoint. Retry.');

      if (snapshotToken) {
        const owner=await tx.getFirstAsync<{token:string}>('SELECT token FROM purchase_stage WHERE scope=?',[key]);
        if (owner?.token!==snapshotToken) throw new Error('Snapshot was replaced. Retry.');
        await tx.runAsync("UPDATE committed_state SET payload=json_set(payload,'$.purchases',json((SELECT json_group_object(purchase_id,json(payload)) FROM staged_purchases WHERE scope=?))) WHERE id=1",[key]);
        await tx.runAsync('DELETE FROM staged_purchases WHERE scope=?',[key]);
        await tx.runAsync('DELETE FROM purchase_stage WHERE scope=?',[key]);
      }
      // Build the projection inside SQLite. A phone holds at most one network
      // page at a time even when its household has years of purchase history.
      for (const entry of records) {
        const path = purchasePath(entry.entity_id);
        if (entry.entity_type==='purchase' && entry.kind==='purchase.undo') {
          const existing=await tx.getFirstAsync<{found:number}>('SELECT json_type(payload,?) IS NOT NULL AS found FROM committed_state WHERE id=1',[path]);
          if (!existing?.found) throw new Error('Undo has no recorded purchase.');
          await tx.runAsync("UPDATE committed_state SET payload=json_set(payload,?,json('true')) WHERE id=1",[path+'.reversed']);
        } else {
          const purchase=purchaseRecord(entry);
          await tx.runAsync('UPDATE committed_state SET payload=json_set(payload,?,json(?)) WHERE id=1',[path,encode(purchase)]);
        }
      }
      for (const [id,receipt] of confirmed) {
        const path=purchasePath(receipt.purchase_id);
        await tx.runAsync(`INSERT OR IGNORE INTO purchase_receipts(operation_id,outcome)
          SELECT ?,? FROM committed_state WHERE id=1 AND json_type(payload,?)='object'
          AND (?='purchase.record' OR json_extract(payload,?)=1)`,
          [id,receipt.outcome,path,receipt.kind,path+'.reversed']);
      }
      // Overlay pending local commands before switching the visible projection.
      await tx.runAsync("INSERT OR REPLACE INTO metadata(key,value) SELECT 'purchaseOverlay',json_extract(payload,'$.purchases') FROM committed_state WHERE id=1");
      const pending=await tx.getAllAsync<{payload:string}>('SELECT payload FROM pending_outbox ORDER BY device_sequence');
      for (const row of pending) {
        const op=decode<LocalOperation>(row.payload);
        if (op.memberGrantId!==session.grantId || op.deviceId!==session.deviceId) continue;
        const cmd=op.command;
        if (cmd.kind!=='purchase.add' && cmd.kind!=='purchase.reverse') continue;
        const path=purchasePath(cmd.purchaseId);
        const relative=path.replace('$.purchases','$');
        if (cmd.kind==='purchase.add') {
          await tx.runAsync(`UPDATE metadata SET value=json_insert(value,?,json((SELECT json_extract(payload,?) FROM optimistic_state WHERE id=1)))
            WHERE key='purchaseOverlay' AND (SELECT json_type(payload,?) FROM optimistic_state WHERE id=1)='object'`,[relative,path,path]);
        } else {
          await tx.runAsync("UPDATE metadata SET value=json_set(value,?,json('true')) WHERE key='purchaseOverlay' AND json_type(value,?)='object'",[relative+'.reversed',relative]);
        }
      }
      await tx.runAsync("UPDATE optimistic_state SET payload=json_set(payload,'$.purchases',json((SELECT value FROM metadata WHERE key='purchaseOverlay'))) WHERE id=1");
      await tx.runAsync("DELETE FROM metadata WHERE key='purchaseOverlay'");
      await tx.runAsync('INSERT OR REPLACE INTO metadata(key,value) VALUES (?,?)',[key,next]);
      checkAccess();
    });
    cursor = next;
  }
  for (;;) {
    const response = await request('changes'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
    if (response.status !== 410) {
      const page:Page = await response.json();
      await install(page.changes,page.cursor);
      if (!page.has_more) return;
      continue;
    }

    let path = 'snapshot';
    let token:string|undefined, head:string|undefined;
    for (;;) {
      const part = await request(path);
      if (part.status === 410) break; // Discard staged pages and bootstrap again.
      const page:Snapshot = await part.json();
      if (token && (page.token !== token || page.head_cursor !== head)) throw new Error('Snapshot boundary changed.');
      await stage(page,token===undefined);
      token = page.token;
      head = page.head_cursor;

      if (page.next_page === null) {
        await install([],head,token);
        break;
      }
      path = 'snapshot?token='+encodeURIComponent(token)+'&page='+encodeURIComponent(page.next_page);
    }
  }
}
