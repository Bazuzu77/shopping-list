import { describe, expect, it } from 'vitest';
import { emptyState, reduce, remaining, effectivePurchased } from './reduce';
import { createOperation, purchaseRemaining } from './commands';
import type { LocalCommand, LocalState } from './types';

const context={accountId:'account-a',householdId:'house-a',memberGrantId:'grant-a',deviceId:'device-a'};
const op=(command:LocalCommand,id:string,seq=1)=>createOperation(context,command,()=>id,seq);
const add:LocalCommand={kind:'demand.add',demandId:'d1',listId:'list-a',product:{id:'milk',name:'Milk',usualUnitId:'litre'},unitId:'litre',unitMode:'decimal',requestedMilli:5000n,assigneeId:'member-a',observedCompletedDemandIds:[]};
const purchase=(id:string,amount:bigint):Extract<LocalCommand,{kind:'purchase.add'}>=>({kind:'purchase.add',purchaseId:id,demandId:'d1',quantityMilli:amount,unitId:'litre'});
const seed=()=>reduce(emptyState('account-a','house-a','list-a'),op(add,'add'));
describe('shopping accounting',()=>{
 it('sums separate purchases and ignores identical delivery retries',()=>{
  const initial=seed(); const a=op(purchase('p1',2000n),'buy1',2);
  let s=reduce(initial,a); s=reduce(s,op(purchase('p2',3000n),'buy2',3));
  expect(effectivePurchased(s,'d1')).toBe(5000n);
  expect(remaining(s,'d1')).toBe(0n);
  expect(reduce(s,a)).toEqual(s);
  expect(initial.purchases).toEqual({});
 });
 it('undo reopens a need without rewriting a later requested amount',()=>{
  let s=reduce(seed(),op(purchase('p1',5000n),'buy',2));
  s=reduce(s,op({kind:'demand.quantity.set',demandId:'d1',quantityMilli:7000n},'edit',3));
  s=reduce(s,op({kind:'purchase.reverse',purchaseId:'p1'},'undo',4));
  expect(s.demands.d1?.requestedMilli).toBe(7000n);
  expect(remaining(s,'d1')).toBe(7000n);
 });
 it('new shopping cycles do not inherit old purchases',()=>{
  let s=reduce(seed(),op(purchase('p1',5000n),'buy',2));
  s=reduce(s,op({...add,demandId:'d2',observedCompletedDemandIds:['d1']},'new',3));
  expect(remaining(s,'d2')).toBe(5000n);
  s=reduce(s,op({kind:'purchase.reverse',purchaseId:'p1'},'undo',4));
  expect(remaining(s,'d2')).toBe(5000n);
 });
 it('keeps explicit overpurchase and historical labels',()=>{
  let s=reduce(seed(),op(purchase('p1',6000n),'buy',2));
  expect(effectivePurchased(s,'d1')).toBe(6000n);
  expect(remaining(s,'d1')).toBe(0n);
  expect(()=>purchaseRemaining(s,'d1','p2')).toThrow();
  s={...s,products:{...s.products,milk:{...s.products.milk!,name:'New milk'}}};
  expect(s.purchases.p1?.productName).toBe('Milk');
 });
 it('defaults a purchase to the remaining quantity',()=>{
  const s=reduce(seed(),op(purchase('p1',2000n),'buy',2));
  expect(purchaseRemaining(s,'d1','p2').quantityMilli).toBe(3000n);
 });
 it('rejects mismatched retry payloads and duplicate purchase IDs',()=>{
  const s=reduce(seed(),op(purchase('p1',2000n),'buy',2));
  expect(()=>reduce(s,op(purchase('p1',3000n),'buy',2))).toThrow();
  expect(()=>reduce(s,op(purchase('p1',2000n),'different',3))).toThrow();
 });
 it('rejects cross-account, cross-household and cross-list references',()=>{
  const s=seed();
  expect(()=>reduce(s,{...op(purchase('p1',2000n),'buy'),accountId:'other'})).toThrow();
  expect(()=>reduce(s,{...op(purchase('p1',2000n),'buy'),householdId:'other'})).toThrow();
  expect(()=>reduce(s,op({...add,listId:'other',demandId:'d2'},'add2'))).toThrow();
 });
 it('rejects incompatible units, invalid amounts and unknown undo',()=>{
  const s=seed();
  expect(()=>reduce(s,op({...purchase('p1',1000n),unitId:'carton'},'buy'))).toThrow();
  for(const amount of [0n,-1n,1000000001n]) expect(()=>reduce(s,op(purchase('p1',amount),'buy'))).toThrow();
  expect(()=>reduce(s,op({kind:'purchase.reverse',purchaseId:'unknown'},'undo'))).toThrow();
 });
 it('allows whole units only for count demand and preserves inputs',()=>{
  const s=reduce(emptyState('account-a','house-a','list-a'),op({...add,unitMode:'integer',unitId:'carton'},'add'));
  expect(()=>reduce(s,op({...purchase('p1',1500n),unitId:'carton'},'buy'))).toThrow();
  expect(()=>reduce(s,op({kind:'demand.quantity.set',demandId:'d1',quantityMilli:1500n},'edit'))).toThrow();
  expect(s.demands.d1?.requestedMilli).toBe(5000n);
 });
 it('requires a fresh need to observe completion of an older matching one',()=>{
  expect(()=>reduce(seed(),op({...add,demandId:'d2'},'new'))).toThrow();
 });
});
