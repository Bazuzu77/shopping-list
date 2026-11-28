import { openDatabaseAsync } from 'expo-sqlite';
import type { SqlConnection, SqlDatabase } from './database';
export async function openNativeDatabase(name:string):Promise<SqlDatabase> {
 const db=await openDatabaseAsync(name);
 const connection=(source:typeof db):SqlConnection=>({
  execAsync:sql=>source.execAsync(sql),
  runAsync:(sql,params=[])=>source.runAsync(sql,params),
  getFirstAsync:<T>(sql:string,params=[])=>source.getFirstAsync<T>(sql,params),
  getAllAsync:<T>(sql:string,params=[])=>source.getAllAsync<T>(sql,params),
 });
 return {...connection(db),closeAsync:()=>db.closeAsync(),withExclusiveTransactionAsync:callback=>db.withExclusiveTransactionAsync(tx=>callback(connection(tx)))};
}
