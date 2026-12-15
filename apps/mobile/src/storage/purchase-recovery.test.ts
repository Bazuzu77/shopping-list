import { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vitest';
import { createLocalStore } from './store';
import type { SqlConnection, SqlValue } from './database';
import { createOperation } from '../domain/commands';

it('installs a complete snapshot atomically and preserves a purchase queued while offline', async()=>{
  const sql = new DatabaseSync(':memory:');
  const tx:SqlConnection = {
    execAsync:async s=>sql.exec(s),
    runAsync:async(s,p=[])=>sql.prepare(s).run(...p),
    getFirstAsync:async<T>(s:string,p:SqlValue[]=[])=>(sql.prepare(s).get(...p)??null) as T|null,
    getAllAsync:async<T>(s:string,p:SqlValue[]=[])=>sql.prepare(s).all(...p) as T[],
  };
  const id={accountId:'alice',householdId:'home',listId:'list',memberGrantId:'grant',deviceId:'phone'};
  const store=await createLocalStore({...tx,closeAsync:async()=>sql.close(),withExclusiveTransactionAsync:async f=>{
    sql.exec('BEGIN');try{await f(tx);sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}
  }},id);
  await store.submit(createOperation(id,{kind:'demand.add',demandId:'milk',listId:'list',product:{id:'product',name:'Milk',usualUnitId:null},unitId:null,unitMode:'integer',requestedMilli:2000n,assigneeId:null,observedCompletedDemandIds:[]},()=> 'add',1));
  await store.submit(createOperation(id,{kind:'purchase.add',purchaseId:'local',demandId:'milk',quantityMilli:1000n,unitId:null},()=> 'buy',2));
  await store.submit(createOperation(id,{kind:'purchase.add',purchaseId:'remote',demandId:'milk',quantityMilli:1000n,unitId:null},()=> 'remote-local-operation',3));
  const receipt={operation_id:'remote',purchase_id:'remote',kind:'purchase.record',outcome:'applied',request:{demand_id:'milk',quantity_milli:1000}};
  const session={...id,grantId:'grant',apiOrigin:'https://test.invalid',bearer:'test'};
  const entry={entity_type:'purchase',entity_id:'remote',kind:'purchase.record',payload:{actor_id:'bob',demand_id:'milk',quantity_milli:1000,unit_id:null,product_name:'Milk'}};
  const page={token:'token',head_cursor:'head',records:[entry],next_page:'1'};
  const fetcher=vi.fn();
  vi.stubGlobal('fetch',fetcher);
  try {
    fetcher.mockResolvedValueOnce(Response.json({receipts:[receipt]})).mockResolvedValueOnce(new Response(null,{status:410})).mockResolvedValueOnce(Response.json(page)).mockRejectedValueOnce(new Error('offline'));
    await expect(store.recoverPurchases(session)).rejects.toThrow('offline');
    expect(Object.keys((await store.read()).purchases)).toEqual(['local','remote']);
    fetcher.mockResolvedValueOnce(Response.json({receipts:[receipt]})).mockResolvedValueOnce(new Response(null,{status:410})).mockResolvedValueOnce(Response.json(page))
      .mockResolvedValueOnce(Response.json({...page,records:[{...entry,kind:'purchase.undo'}],next_page:null}))
      .mockResolvedValueOnce(Response.json({changes:[],cursor:'head',has_more:false}));
    await store.recoverPurchases(session);
    const state=await store.read();
    expect((await store.pending()).map(op=>op.id)).toEqual(['add','buy']);
    expect(await store.nextSequence()).toBe(4);
    expect(sql.prepare('SELECT count(*) AS n FROM staged_purchases').get()?.n).toBe(0);
    expect(state.purchases.remote?.reversed).toBe(true);
    expect(state.purchases.local?.reversed).toBe(false);
    expect(await store.pending()).toHaveLength(2);
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain('changes?cursor=head');
    await store.submit(createOperation(id,{kind:'purchase.reverse',purchaseId:'remote'},()=> 'undo-again',4));
    fetcher.mockResolvedValueOnce(Response.json({receipts:[{
      operation_id:'undo-again',purchase_id:'remote',kind:'purchase.undo',outcome:'already_undone',request:{}
    }]})).mockResolvedValueOnce(Response.json({changes:[],cursor:'head',has_more:false}));
    await store.recoverPurchases(session);
    expect((await store.pending()).map(op=>op.id)).toEqual(['add','buy']);
    expect(await store.nextSequence()).toBe(5);
  } finally {vi.unstubAllGlobals();await store.close();}
});
