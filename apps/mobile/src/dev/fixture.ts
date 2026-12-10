import { openNativeDatabase } from '../storage/native-database';
import { createLocalStore } from '../storage/store';
import { AccountAccess } from '../auth/account-access';
import { guardStore } from '../auth/guarded-store';
export type FixtureAccount='alpha'|'beta';
export const fixtureHousehold = {
 id: 'fixture-household',
 name: 'Family shopping',
 participants: ['Alpha', 'Beta'],
};
export const fixtureContext=(accountId:FixtureAccount)=>({accountId,householdId:fixtureHousehold.id,memberGrantId:`fixture-member-${accountId}`,deviceId:`fixture-device-${accountId}`});
const access=new AccountAccess();
let activeAccount:FixtureAccount|null=null;
export async function openAccountStore(accountId:FixtureAccount) {
 if(!__DEV__)throw new Error('Test accounts are unavailable in release builds.');
 // Synthetic access is only for this development fixture; production needs verified identity.
 const identity={issuer:'fixture://local',subject:accountId,accountId};
 if(activeAccount!==accountId){access.signIn({...identity,expiresAt:Number.MAX_SAFE_INTEGER});activeAccount=accountId;}
 const lease=access.lease(identity);
 const db=await openNativeDatabase(`fixture-${accountId}.db`);
 try{return guardStore(await createLocalStore(db,{accountId,householdId:fixtureHousehold.id,listId:'fixture-list'}),lease);}catch(error){await db.closeAsync();throw error;}
}
