import type { LocalState } from '../domain/types';
import type { LocalStore } from '../storage/store';
import { AccountAccessError,type AccessLease } from './account-access';

/** A lease must be granted before opening the raw store. Do not expose raw handles to screens. */
export function guardStore(raw:LocalStore,lease:AccessLease):LocalStore {
 lease.assertLocal();
 if(raw.accountId!==lease.identity.accountId)throw new AccountAccessError('The store belongs to another account.');
 let closed=false;let closing:Promise<void>|null=null;
 const inFlight=new Set<Promise<unknown>>();
 const assert=()=>{
  if(closed)throw new AccountAccessError('This account store is closed.');
  lease.assertLocal();
 };
 const run=async<T>(action:()=>Promise<T>):Promise<T>=>{
  assert();const task=action();inFlight.add(task);
  try{const result=await task;assert();return result;}finally{inFlight.delete(task);}
 };
 const checkState=(state:LocalState)=>{
  if(state.accountId!==lease.identity.accountId)throw new AccountAccessError('The saved data belongs to another account.');
  return state;
 };
 return {
  get accountId(){return lease.identity.accountId;},
  read:async()=>checkState(await run(()=>raw.read())),
  recoverPurchases:(session,checkAccess)=>run(()=>raw.recoverPurchases(session,()=>{assert();lease.assertSharing();checkAccess?.();})),
  pending:async()=>{
   const operations=await run(()=>raw.pending());
   if(operations.some(op=>op.accountId!==lease.identity.accountId))throw new AccountAccessError('The pending changes belong to another account.');
   return operations;
  },
  nextSequence:()=>run(()=>raw.nextSequence()),
  purchasedCollapsed:()=>run(()=>raw.purchasedCollapsed()),
  setPurchasedCollapsed:value=>run(()=>raw.setPurchasedCollapsed(value)),
  submit:operation=>run(async()=>{
   if(operation.accountId!==lease.identity.accountId)throw new AccountAccessError('This change belongs to another account.');
   return checkState(await raw.submit(operation));
  }),
  close:()=>{
   if(!closing){closed=true;closing=(async()=>{await Promise.allSettled([...inFlight]);await raw.close();})();}
   return closing;
  },
 };
}
