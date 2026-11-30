import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { emptyState } from '../domain/reduce';
const stubs=vi.hoisted(()=>({open:vi.fn(),create:vi.fn()}));
vi.mock('../storage/native-database',()=>({openNativeDatabase:stubs.open}));
vi.mock('../storage/store',()=>({createLocalStore:stubs.create}));
beforeEach(()=>{
 vi.resetModules();vi.stubGlobal('__DEV__',true);
 stubs.open.mockImplementation(async()=>({closeAsync:vi.fn(async()=>{})}));
 stubs.create.mockImplementation(async(_db,identity)=>({accountId:identity.accountId,read:async()=>emptyState(identity.accountId,identity.householdId,identity.listId),close:async()=>{}}));
});
afterEach(()=>vi.unstubAllGlobals());
it('opening a different fixture account invalidates previously opened handles',async()=>{
 const {openAccountStore}=await import('./fixture');
 const alpha=await openAccountStore('alpha');const beta=await openAccountStore('beta');
 await expect(alpha.read()).rejects.toThrow();expect((await beta.read()).accountId).toBe('beta');
 const alphaAgain=await openAccountStore('alpha');await expect(beta.read()).rejects.toThrow();
 expect((await alphaAgain.read()).accountId).toBe('alpha');await expect(alpha.read()).rejects.toThrow();
});
it('an earlier account open cannot return a usable handle after a later account opens',async()=>{
 let finish!:()=>void;stubs.open.mockImplementationOnce(()=>new Promise(resolve=>{finish=()=>resolve({closeAsync:vi.fn(async()=>{})});}));
 const {openAccountStore}=await import('./fixture');
 const opening= openAccountStore('alpha');const rejected=expect(opening).rejects.toThrow();
 const beta=await openAccountStore('beta');finish();await rejected;expect((await beta.read()).accountId).toBe('beta');
});
