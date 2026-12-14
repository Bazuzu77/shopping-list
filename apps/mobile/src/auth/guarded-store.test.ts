import { expect,it,vi } from 'vitest';
import { AccountAccess } from './account-access';
import { guardStore } from './guarded-store';
import { emptyState } from '../domain/reduce';
import type { LocalStore } from '../storage/store';
import { createOperation } from '../domain/commands';
const identity={issuer:'https://identity.example',subject:'subject-a',accountId:'a'};
function setup(){
 const access=new AccountAccess(()=>1000);access.signIn({...identity,expiresAt:2000});
 const state=emptyState('a','h','l');
 const raw={accountId:'a',read:vi.fn(async()=>state),pending:vi.fn(async():Promise<import('../domain/types').LocalOperation[]>=>[]),nextSequence:vi.fn(async()=>1),
  recoverPurchases:vi.fn(async()=>{}),submit:vi.fn(async()=>state),purchasedCollapsed:vi.fn(async()=>true),setPurchasedCollapsed:vi.fn(async()=>{}),close:vi.fn(async()=>{})} satisfies LocalStore;
 const store=guardStore(raw,access.lease(identity));return {access,state,raw,store};
}
it('blocks all data access after sign-out without deleting or closing the stored work',async()=>{
 const {access,raw,store}=setup();access.lease(identity).signOut(2,true);
 for(const action of [()=>store.read(),()=>store.pending(),()=>store.nextSequence(),()=>store.purchasedCollapsed(),()=>store.setPurchasedCollapsed(false)])await expect(action()).rejects.toThrow();
 expect(raw.read).not.toHaveBeenCalled();expect(raw.setPurchasedCollapsed).not.toHaveBeenCalled();expect(raw.close).not.toHaveBeenCalled();
});
it('withholds a read that completes after switching accounts',async()=>{
 const {access,raw,store,state}=setup();let finish!:(value:typeof state)=>void;
 raw.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const read=store.read();const rejected=expect(read).rejects.toThrow();
 access.signIn({...identity,accountId:'b',subject:'other',expiresAt:2000});finish(state);await rejected;
});
it('allows cleanup but keeps closed handles closed after the same account signs in again',async()=>{
 const {access,raw,store}=setup();await store.close();await store.close();
 access.signIn({...identity,expiresAt:2000});await expect(store.read()).rejects.toThrow();expect(raw.close).toHaveBeenCalledTimes(1);
});
it('rejects a store returning data for another account',async()=>{
 const {raw,store}=setup();raw.read.mockResolvedValue(emptyState('b','h','l'));
 await expect(store.read()).rejects.toThrow();
});

it('blocks writes and foreign pending operations as well as reads',async()=>{
 const {access,raw,store}=setup();
 const operation=createOperation({accountId:'b',householdId:'h',memberGrantId:'m',deviceId:'d'},{kind:'purchase.reverse',purchaseId:'p'},()=> 'op',1);
 await expect(store.submit(operation)).rejects.toThrow();expect(raw.submit).not.toHaveBeenCalled();
 raw.pending.mockResolvedValue([operation]);await expect(store.pending()).rejects.toThrow();
 access.lease(identity).signOut(0);await expect(store.submit({...operation,accountId:'a'})).rejects.toThrow();expect(raw.submit).not.toHaveBeenCalled();
});

it('lets an already-started save finish privately but withholds its result after sign-out',async()=>{
 const {access,raw,store,state}=setup();let finish!:(value:typeof state)=>void;
 raw.submit.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const operation=createOperation({accountId:'a',householdId:'h',memberGrantId:'m',deviceId:'d'},{kind:'purchase.reverse',purchaseId:'p'},()=> 'op',1);
 const saving=store.submit(operation);const rejected=expect(saving).rejects.toThrow();
 access.lease(identity).signOut(1,true);finish(state);await rejected;expect(raw.submit).toHaveBeenCalledTimes(1);
});

it('rejects a mismatched store before any preference or sequence can be accessed',()=>{
 const {access,raw}=setup();
 expect(()=>guardStore({...raw,accountId:'b'},access.lease(identity))).toThrow();
});

it('hides a closing store immediately and waits for active operations before closing SQLite',async()=>{
 const {raw,store,state}=setup();let finish!:(value:typeof state)=>void;
 raw.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const reading=store.read();const rejected=expect(reading).rejects.toThrow();
 const closing=store.close();expect(raw.close).not.toHaveBeenCalled();
 await expect(store.pending()).rejects.toThrow();finish(state);await rejected;await closing;
 expect(raw.close).toHaveBeenCalledTimes(1);
});
