import { it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runStorageChecks } from '../dev/storage-checks';
import type { SqlDatabase, SqlConnection, SqlValue } from './database';
it('saves real SQLite changes atomically and isolates accounts',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'shopping-storage-'));
 const handles:DatabaseSync[]=[];
 try {
  const results=await runStorageChecks(async name=>{
   const db=new DatabaseSync(join(folder,name+'.db'));handles.push(db);
   const tx:SqlConnection={
    execAsync:async sql=>{db.exec(sql);},
    runAsync:async(sql,params=[])=>{db.prepare(sql).run(...params);},
    getFirstAsync:async<T>(sql:string,params:SqlValue[]=[])=> (db.prepare(sql).get(...params)??null) as T|null,
    getAllAsync:async<T>(sql:string,params:SqlValue[]=[])=> db.prepare(sql).all(...params) as T[],
   };
   const adapter:SqlDatabase={...tx,closeAsync:async()=>db.close(),withExclusiveTransactionAsync:async cb=>{
    db.exec('BEGIN EXCLUSIVE');try{await cb(tx);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
   }};return adapter;
  });
  expect(results).toContain('offline deletion, purchase preservation and fresh shopping need');
  expect(results).toHaveLength(6);
 } finally {
  for(const db of handles)try{db.close();}catch{}
  await rm(folder,{recursive:true,force:true});
 }
});
