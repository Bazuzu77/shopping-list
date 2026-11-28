export type SqlValue = string | number | null;
export interface SqlConnection {
 execAsync(sql:string):Promise<void>;
 runAsync(sql:string,params?:SqlValue[]):Promise<unknown>;
 getFirstAsync<T>(sql:string,params?:SqlValue[]):Promise<T|null>;
 getAllAsync<T>(sql:string,params?:SqlValue[]):Promise<T[]>;
}
export interface SqlDatabase extends SqlConnection {
 withExclusiveTransactionAsync(callback:(tx:SqlConnection)=>Promise<void>):Promise<void>;
 closeAsync():Promise<void>;
}
