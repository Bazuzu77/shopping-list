import { encode } from '../domain/codec';
import { createLocalStore } from '../storage/store';
import type { SqlDatabase, SqlConnection } from '../storage/database';
import { createLocalOperation, createOperation } from '../domain/commands';
import type { LocalCommand } from '../domain/types';
import { demandsInAdditionOrder } from '../domain/selectors';
import { AccountAccess } from '../auth/account-access';
import { guardStore } from '../auth/guarded-store';
const check=(ok:unknown,message:string)=>{if(!ok)throw new Error(message);};
export async function runStorageChecks(open:(name:string)=>Promise<SqlDatabase>):Promise<string[]> {
 const results:string[]=[];
 const context={accountId:'alpha',householdId:'house',memberGrantId:'member',deviceId:'device'};
 const command:LocalCommand={kind:'demand.add',demandId:'d1',listId:'list',product:{id:'milk',name:'Milk',usualUnitId:'litre'},unitId:'litre',unitMode:'decimal',requestedMilli:2000n,assigneeId:'member',observedCompletedDemandIds:[]};
 const op=createOperation(context,command,()=> 'add',1);
 const identity={accountId:'alpha',householdId:'house',listId:'list'};
 let db=await open('durable');
 let store=await createLocalStore(db,identity);
 await store.submit(op);
 await store.close();
 db=await open('durable'); store=await createLocalStore(db,identity);
 check((await store.read()).demands.d1?.requestedMilli===2000n,'Saved state missing after reopen');
 check((await store.pending()).length===1,'Outbox missing after reopen');
 await store.submit(op);
 check((await store.pending()).length===1,'Duplicate retry');
 let rejected=false;
 try {await store.submit({...op,command:{...command,requestedMilli:3000n}});}catch{rejected=true;}
 check(rejected,'Mismatched retry accepted');
 check(await store.nextSequence()===2,'Wrong device sequence');
 for(const [id,sequence] of [['z-first',2],['a-second',3]] as const){
  await store.submit(createOperation(context,{...command,demandId:id,product:{id,name:id,usualUnitId:'litre'}},()=>id,sequence));
 }
 await store.close();
 store=await createLocalStore(await open('durable'),identity);
 check(demandsInAdditionOrder(await store.read()).map(d=>d.id).join(',')==='d1,z-first,a-second','Addition order changed after reopening');
 await store.close(); results.push('restart, addition order, migration rerun, exact serialization and idempotency');

 for (const bought of [500n, 2000n]) {
  const name = 'delete-' + bought;
  let shopping = await createLocalStore(await open(name), identity);
  const submit = async (change: LocalCommand, id: string) => shopping.submit(createLocalOperation(
   await shopping.read(), context, change, () => id, await shopping.nextSequence(),
  ));
  await submit(command, 'add');
  await submit({kind:'purchase.add', purchaseId:'purchase', demandId:'d1', quantityMilli:bought, unitId:'litre'}, 'buy');
  const originalPurchase = (await shopping.read()).purchases.purchase;
  check(originalPurchase?.quantityMilli === bought && originalPurchase.reversed === false, 'Expected an active purchase before deletion');
  const originalRecord = encode(originalPurchase);
  await submit({kind:'demand.delete', demandId:'d1'}, 'remove');
  await shopping.close();

  shopping = await createLocalStore(await open(name), identity);
  const saved = await shopping.read();
  check(demandsInAdditionOrder(saved).length === 0, 'Deleted item reappeared after reopen');
  check(saved.products.milk?.name === 'Milk', 'Deleting an item removed the saved product');
  check(encode(saved.purchases.purchase) === originalRecord, 'Deleting an item changed purchase history');
  check((await shopping.pending()).some(op => op.command.kind === 'demand.delete' && op.command.demandId === 'd1'), 'Pending deletion missing after reopen');

  const fresh = await submit({...command, demandId:'d2', product:saved.products.milk!}, 'add-again');
  check(demandsInAdditionOrder(fresh).map(d => d.id).join() === 'd2', 'Adding the saved product did not start a fresh need');
  check(fresh.purchases.purchase?.demandId === 'd1', 'Fresh need inherited the previous purchase');
  await shopping.close();
 }
 results.push('offline deletion, purchase preservation and fresh shopping need');

 for(const fault of ['outbox','projection'] as const){
  const raw=await open('fault-'+fault);
  let enabled=true;
  const wrapped:SqlDatabase={...raw,withExclusiveTransactionAsync:async callback=>raw.withExclusiveTransactionAsync(async tx=>{
   const failing:SqlConnection={...tx,runAsync:async(sql,params=[])=>{
    const result=await tx.runAsync(sql,params);
    if(enabled&&((fault==='outbox'&&sql.startsWith('INSERT INTO outbox'))||(fault==='projection'&&sql.startsWith('UPDATE optimistic_state'))))throw new Error('Injected save failure');
    return result;
   }}; await callback(failing);
  })};
  const s=await createLocalStore(wrapped,identity);
  let failed=false;try{await s.submit(op);}catch{failed=true;}
  check(failed,'Fault not triggered');
  check((await s.pending()).length===0,'Partial outbox committed');
  check(Object.keys((await s.read()).demands).length===0,'Partial state committed');
  check(await s.nextSequence()===1,'Sequence not rolled back');
  enabled=false;await s.submit(op);
  check((await s.pending()).length===1,'Retry after rollback failed');
  await s.close();results.push('rollback after '+fault);
 }
 const a=await createLocalStore(await open('account-a'),identity);
 const b=await createLocalStore(await open('account-b'),{...identity,accountId:'beta'});
 await a.submit(op);await a.setPurchasedCollapsed(false);
 check(Object.keys((await b.read()).demands).length===0,'Account data leaked');
 check((await b.pending()).length===0,'Account outbox leaked');
 check(await b.purchasedCollapsed()===true,'Preference leaked');
 let rejectedAccount=false;try{await b.submit(op);}catch{rejectedAccount=true;}
 check(rejectedAccount,'Cross-account submission accepted');
 const access=new AccountAccess(()=>1000);
 const account={issuer:'fixture://checks',subject:'alpha',accountId:'alpha',expiresAt:2000};
 access.signIn(account);const lease=access.lease(account);const guarded=guardStore(a,lease);
 check(lease.signOut((await guarded.pending()).length)==='confirmation_required','Pending-work warning missing');
 lease.signOut(1,true);
 let signedOutBlocked=false;try{await guarded.read();}catch{signedOutBlocked=true;}
 check(signedOutBlocked,'Signed-out account still readable');
 access.signIn(account);const reopened=guardStore(a,access.lease(account));
 check((await reopened.pending()).length===1,'Sign-out deleted pending work');
 check((await reopened.read()).demands.d1?.requestedMilli===2000n,'Sign-out deleted saved shopping data');
 await reopened.close();await b.close();results.push('account isolation, sign-out preservation and preferences');
 const bound=await open('account-a'); let wrongBinding=false;
 try{await createLocalStore(bound,{...identity,accountId:'beta'});}catch{wrongBinding=true;}
 check(wrongBinding,'Account database rebound');await bound.closeAsync();
 results.push('account binding');return results;
}
