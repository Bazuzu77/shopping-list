import type { SqlConnection } from './database';
export async function migrate(tx:SqlConnection) {
 const version=await tx.getFirstAsync<{user_version:number}>('PRAGMA user_version');
 if((version?.user_version??0)>1) throw new Error('This database needs a newer app.');
 await tx.execAsync(`CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS outbox (operation_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, payload TEXT NOT NULL, device_id TEXT NOT NULL, device_sequence INTEGER NOT NULL, status TEXT NOT NULL CHECK(status='pending'), UNIQUE(device_id,device_sequence));
 CREATE TABLE IF NOT EXISTS committed_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS optimistic_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL);
 PRAGMA user_version=1;`);
}
