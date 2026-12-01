import { expect,it,vi } from 'vitest';
import { createSupabaseAttempt, readAuthConfig } from './supabase-sign-in';

it('refuses to start without cryptographic randomness and SHA-256 support',async()=>{
 vi.stubGlobal('crypto',undefined);
 try{
  const attempt=createSupabaseAttempt({url:'https://project.supabase.co',key:'sb_publishable_test'});
  await expect(attempt.authorize('google','household-shopping-dev://auth/callback')).rejects.toThrow();
 }finally{vi.unstubAllGlobals();}
});

it('requires an HTTPS project URL and a publishable key',()=>{
 expect(readAuthConfig(undefined,undefined)).toBeNull();
 expect(readAuthConfig('http://project.supabase.co','sb_publishable_test')).toBeNull();
 expect(readAuthConfig('https://project.supabase.co','sb_secret_private')).toBeNull();
 expect(readAuthConfig('https://project.supabase.co','sb_publishable_test')).toEqual({url:'https://project.supabase.co',key:'sb_publishable_test'});
});
it('uses real SDK PKCE and checks identity with the service before returning it',async()=>{
 const calls:{url:string;body:any}[]=[];
 const fetcher:typeof fetch=async(input,init)=>{
  const url=String(input);calls.push({url,body:init?.body?JSON.parse(String(init.body)):null});
  if(url.endsWith('/logout?scope=local'))return new Response(null,{status:204});
  const user={id:'person',aud:'authenticated',role:'authenticated',email:'p@example.com',app_metadata:{},user_metadata:{},created_at:'2026-01-01'};
  return new Response(JSON.stringify(url.includes('/token')?{access_token:'access',refresh_token:'refresh',expires_in:3600,token_type:'bearer',user}:user),{headers:{'Content-Type':'application/json'}});
 };
 const attempt=createSupabaseAttempt({url:'https://project.supabase.co',key:'sb_publishable_test'},fetcher);
 const url=new URL(await attempt.authorize('github','household-shopping-dev://auth/callback'));
 expect(url.searchParams.get('provider')).toBe('github');
 expect(url.searchParams.get('code_challenge_method')).toBe('s256');
 expect(url.searchParams.get('code_challenge')).toBeTruthy();
 expect(url.searchParams.get('scopes')).toBe('read:user user:email');
 expect(await attempt.exchange('code')).toEqual({subject:'person',email:'p@example.com'});
 expect(calls[0]?.body.auth_code).toBe('code');expect(calls[0]?.body.code_verifier.length).toBeGreaterThan(30);
 expect(calls[1]?.url).toBe('https://project.supabase.co/auth/v1/user');
 await attempt.close();expect(calls.at(-1)?.url).toContain('scope=local');
});
it('rejects identity verification failure without returning the token response user',async()=>{
 const fetcher:typeof fetch=async input=>new Response(JSON.stringify(String(input).includes('/token')?
  {access_token:'access',refresh_token:'refresh',expires_in:3600,token_type:'bearer',user:{id:'unverified'}}:
  {message:'rejected'}),{status:String(input).includes('/token')?200:401,headers:{'Content-Type':'application/json'}});
 const attempt=createSupabaseAttempt({url:'https://project.supabase.co',key:'sb_publishable_test'},fetcher);
 await attempt.authorize('google','household-shopping-dev://auth/callback');
 await expect(attempt.exchange('code')).rejects.toThrow();
 await attempt.close().catch(()=>{});
});
