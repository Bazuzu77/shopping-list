import { openNativeDatabase } from '../storage/native-database';
import { createLocalStore } from '../storage/store';
export type FixtureAccount='alpha'|'beta';
export const fixtureContext=(accountId:FixtureAccount)=>({accountId,householdId:'fixture-household',memberGrantId:`fixture-member-${accountId}`,deviceId:`fixture-device-${accountId}`});
export async function openAccountStore(accountId:FixtureAccount) {
 if(!__DEV__)throw new Error('Test accounts are unavailable in release builds.');
 const db=await openNativeDatabase(`fixture-${accountId}.db`);
 try{return await createLocalStore(db,{accountId,householdId:'fixture-household',listId:'fixture-list'});}catch(error){await db.closeAsync();throw error;}
}
