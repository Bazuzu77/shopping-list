import { describe, expect, it } from 'vitest';
import { SocialSignIn, type SignInAttempt } from './social-sign-in';

const callback='household-shopping-dev://auth/callback';
function deferred<T>() { let resolve!:(value:T)=>void; const promise=new Promise<T>(r=>{resolve=r;}); return {promise,resolve}; }
function setup(browser:()=>Promise<{type:string;url?:string}>) {
 const exchanged:string[]=[]; let closed=0;
 const attempt:SignInAttempt={authorize:async()=> 'https://example.supabase.co/auth/v1/authorize',
  exchange:async code=>{exchanged.push(code);return {subject:'person',email:'person@example.com'};},
  close:async()=>{closed++;}};
 const flow=new SocialSignIn(()=>attempt,browser,callback);
 return {flow,exchanged,get closed(){return closed;},attempt};
}
describe('social sign-in',()=>{
 it('accepts a code at the exact callback and clears identity on sign-out',async()=>{
  const s=setup(async()=>({type:'success',url:callback+'?code=abc'}));
  expect(await s.flow.start('google')).toEqual({kind:'signed_in',identity:{subject:'person',email:'person@example.com'}});
  expect(s.exchanged).toEqual(['abc']);
  await s.flow.signOut(); expect(s.closed).toBe(1);
 });
 it.each(['https://evil.test/?code=abc',callback+'/other?code=abc',callback+'?code=a&code=b',callback+'#access_token=secret',callback+'?error=secret&code=a',callback+'?code='])('rejects invalid callback %s',async url=>{
  const s=setup(async()=>({type:'success',url}));
  expect(await s.flow.start('github')).toEqual({kind:'error',message:'Sign-in could not be completed. Please try again.'});
  expect(s.exchanged).toEqual([]);expect(s.closed).toBe(1);
 });
 it('treats closing the browser as cancellation',async()=>{
  const s=setup(async()=>({type:'cancel'}));expect(await s.flow.start('google')).toEqual({kind:'cancelled'});expect(s.closed).toBe(1);
 });
 it('blocks another login while one is running',async()=>{
  const pending=deferred<{type:string}>();const s=setup(()=>pending.promise);
  const first=s.flow.start('google');expect(await s.flow.start('github')).toEqual({kind:'busy'});
  pending.resolve({type:'cancel'});await first;
 });
 it('ignores a browser return after sign-out',async()=>{
  const pending=deferred<{type:string;url:string}>();const s=setup(()=>pending.promise);
  const first=s.flow.start('google');await Promise.resolve();await s.flow.signOut();
  pending.resolve({type:'success',url:callback+'?code=old'});
  expect(await first).toEqual({kind:'cancelled'});expect(s.exchanged).toEqual([]);
 });
 it('discards an exchange that finishes after sign-out',async()=>{
  const pending=deferred<{subject:string}>();const s=setup(async()=>({type:'success',url:callback+'?code=old'}));
  s.attempt.exchange=()=>pending.promise;
  const first=s.flow.start('google');await Promise.resolve();await Promise.resolve();await s.flow.signOut();
  pending.resolve({subject:'old'});expect(await first).toEqual({kind:'cancelled'});
  expect(s.closed).toBeGreaterThan(0);
 });
 it('never displays provider exception details',async()=>{
  const s=setup(async()=>{throw new Error('access_token=secret');});
  expect(JSON.stringify(await s.flow.start('google'))).not.toContain('secret');
 });
});
