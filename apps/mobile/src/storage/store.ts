import { recoverPurchases, type PurchaseSession } from './purchase-recovery';
import { encode, decode } from '../domain/codec';
import { emptyState, reduce } from '../domain/reduce';
import type { LocalOperation, LocalState } from '../domain/types';
import type { SqlConnection, SqlDatabase } from './database';
import { migrate } from './migrations';
type Identity={accountId:string;householdId:string;listId:string};
async function read(tx:SqlConnection):Promise<LocalState> {
 const row=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM optimistic_state WHERE id=1');
 if(!row)throw new Error('Local shopping state is missing.');
 return decode<LocalState>(row.payload);
}
export async function createLocalStore(db:SqlDatabase,identity:Identity) {
 const accountId=identity.accountId;
 await db.withExclusiveTransactionAsync(async tx=>{
  await migrate(tx);
  const binding=encode(identity);
  const existing=await tx.getFirstAsync<{value:string}>("SELECT value FROM metadata WHERE key='identity'");
  if(existing&&existing.value!==binding)throw new Error('This database belongs to another account or list.');
  if(!existing){
   await tx.runAsync("INSERT INTO metadata(key,value) VALUES ('identity',?)",[binding]);
   const initial=encode(emptyState(identity.accountId,identity.householdId,identity.listId));
   await tx.runAsync('INSERT INTO committed_state(id,payload) VALUES (1,?)',[initial]);
   await tx.runAsync('INSERT INTO optimistic_state(id,payload) VALUES (1,?)',[initial]);
  }
 });
 return {
  get accountId(){return accountId;},
  read:()=>read(db),
  recoverPurchases:async(session:PurchaseSession, checkAccess:()=>void=()=>{})=>{
   if(session.accountId!==accountId || session.householdId!==identity.householdId) throw new Error("Session and saved household differ.");
   await recoverPurchases(db,session,checkAccess);
  },
  pending:async()=> (await db.getAllAsync<{payload:string}>('SELECT payload FROM pending_outbox ORDER BY device_sequence,operation_id')).map(row=>decode<LocalOperation>(row.payload)),
  nextSequence:async()=> (await db.getFirstAsync<{seq:number}>('SELECT COALESCE(MAX(device_sequence),0)+1 AS seq FROM outbox'))!.seq,
  submit:async(operation:LocalOperation):Promise<LocalState>=>{
   let result:LocalState|undefined;
   await db.withExclusiveTransactionAsync(async tx=>{
    const current=await read(tx);
    result=reduce(current,operation);
    const payload=encode(operation);
    const existing=await tx.getFirstAsync<{fingerprint:string}>('SELECT fingerprint FROM outbox WHERE operation_id=?',[operation.id]);
    if(existing){if(existing.fingerprint!==payload)throw new Error('Change ID reused.');return;}
    await tx.runAsync('INSERT INTO outbox(operation_id,fingerprint,payload,device_id,device_sequence,status) VALUES (?,?,?,?,?,?)',[operation.id,payload,payload,operation.deviceId,operation.deviceSequence,'pending']);
    await tx.runAsync('UPDATE optimistic_state SET payload=? WHERE id=1',[encode(result)]);
   });
   return result!;
  },
  purchasedCollapsed:async()=> (await db.getFirstAsync<{value:string}>("SELECT value FROM metadata WHERE key='purchasedCollapsed'"))?.value!=='false',
  setPurchasedCollapsed:async(value:boolean)=>{await db.runAsync("INSERT INTO metadata(key,value) VALUES ('purchasedCollapsed',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[String(value)]);},
  close:()=>db.closeAsync(),
 };
}
export type LocalStore=Awaited<ReturnType<typeof createLocalStore>>;
