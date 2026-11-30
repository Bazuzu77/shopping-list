import { expect,it } from 'vitest';
import { AccountAccess } from './account-access';
const identity={issuer:'https://identity.example',subject:'subject-a',accountId:'a'};
const session={...identity,expiresAt:2000};

it('starts signed out and only a matching identity gets a lease',()=>{
 const access=new AccountAccess(()=>1000);
 expect(()=>access.lease(identity)).toThrow();
 access.signIn(session);
 expect(()=>access.lease({...identity,subject:'other'})).toThrow();
 expect(()=>access.lease(identity).assertLocal()).not.toThrow();
});
it('preserves local use after expiry but requires successful revalidation before sharing',()=>{
 let now=1000;const access=new AccountAccess(()=>now);access.signIn(session);
 const lease=access.lease(identity);lease.assertSharing();now=2500;
 lease.assertLocal();expect(()=>lease.assertSharing()).toThrow();
 const unavailable=access.beginRevalidation();unavailable({kind:'unavailable'});
 lease.assertLocal();expect(()=>lease.assertSharing()).toThrow();
 const renewed=access.beginRevalidation();renewed({kind:'valid',session:{...session,expiresAt:4000}});
 lease.assertSharing();
});
it('restores expired trusted metadata for local use, never for sharing',()=>{
 const access=new AccountAccess(()=>3000);access.restore(session);
 const lease=access.lease(identity);lease.assertLocal();expect(()=>lease.assertSharing()).toThrow();
});
it('asks about pending work before sign-out and never revives old handles',()=>{
 const access=new AccountAccess(()=>1000);access.signIn(session);const old=access.lease(identity);
 expect(old.signOut(2)).toBe('confirmation_required');old.assertLocal();
 expect(old.signOut(2,true)).toBe('signed_out');expect(()=>old.assertLocal()).toThrow();
 access.signIn(session);expect(()=>old.assertLocal()).toThrow();access.lease(identity).assertLocal();
});
it('ignores a late successful renewal after explicit sign-out',()=>{
 const access=new AccountAccess(()=>1000);access.signIn(session);
 const finish=access.beginRevalidation();access.lease(identity).signOut(0);
 expect(finish({kind:'valid',session})).toBe(false);expect(()=>access.lease(identity)).toThrow();
});
it('ignores earlier concurrent renewals after the latest request revokes access',()=>{
 const access=new AccountAccess(()=>1000);access.signIn(session);const lease=access.lease(identity);
 const first=access.beginRevalidation();const latest=access.beginRevalidation();
 latest({kind:'revoked'});expect(first({kind:'valid',session})).toBe(false);
 expect(()=>lease.assertLocal()).toThrow();expect(()=>access.lease(identity)).toThrow();
});
it('a renewed session cannot change the account, issuer or subject',()=>{
 for(const changed of [{accountId:'b'},{issuer:'https://other.example'},{subject:'replacement-user'}]){
  const access=new AccountAccess(()=>1000);access.signIn(session);const lease=access.lease(identity);
  const finish=access.beginRevalidation();expect(()=>finish({kind:'valid',session:{...session,...changed}})).toThrow();
  expect(()=>lease.assertLocal()).toThrow();
 }
});
it('ordinary expired sign-in differs from revoked access',()=>{
 const access=new AccountAccess(()=>1000);access.signIn(session);const lease=access.lease(identity);
 access.beginRevalidation()({kind:'expired'});lease.assertLocal();expect(()=>lease.assertSharing()).toThrow();
 access.beginRevalidation()({kind:'revoked'});expect(()=>lease.assertLocal()).toThrow();
});
it('copies caller-owned identity and consumes renewal callbacks once',()=>{
 const access=new AccountAccess(()=>1000);const mutable={...session};access.signIn(mutable);mutable.subject='other';
 const lease=access.lease(identity);lease.assertLocal();
 const finish=access.beginRevalidation();expect(finish({kind:'unavailable'})).toBe(true);
 expect(finish({kind:'valid',session})).toBe(false);expect(()=>lease.assertSharing()).toThrow();
});
it('refuses invalid session metadata and invalid pending counts',()=>{
 const access=new AccountAccess(()=>1000);
 expect(()=>access.signIn({...session,expiresAt:900})).toThrow();
 expect(()=>access.restore({...session,subject:''})).toThrow();
 access.signIn(session);expect(()=>access.lease(identity).signOut(-1)).toThrow();
});

it('an old sign-out confirmation cannot sign out a newly signed-in account',()=>{
 const access=new AccountAccess(()=>1000);access.signIn(session);const old=access.lease(identity);
 expect(old.signOut(1)).toBe('confirmation_required');
 const next={...session,subject:'subject-b',accountId:'b'};access.signIn(next);
 expect(old.signOut(1,true)).toBe('stale');access.lease(next).assertLocal();
});
