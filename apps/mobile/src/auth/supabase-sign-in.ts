import { createClient } from '@supabase/supabase-js';
import type { SignInAttempt } from './social-sign-in';

export type AuthConfig={url:string;key:string};
export function readAuthConfig(url:string|undefined,key:string|undefined):AuthConfig|null{
 try{
  const parsed=new URL(url!);
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash||
   parsed.pathname!=='/'||!key?.startsWith('sb_publishable_'))return null;
  return {url:parsed.origin,key};
 }catch{return null;}
}

/** Evaluation sessions never reach disk or the fixture account coordinator. */
export function createSupabaseAttempt(config:AuthConfig,fetcher?:typeof fetch):SignInAttempt{
 const client=createClient(config.url,config.key,{
  auth:{flowType:'pkce',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  ...(fetcher?{global:{fetch:fetcher}}:{}),
 });
 return {
  async authorize(provider,redirectTo){
   if(typeof globalThis.crypto?.getRandomValues!=='function'||typeof globalThis.crypto?.subtle?.digest!=='function'||typeof TextEncoder==='undefined')throw new Error('Secure cryptography unavailable');
   const {data,error}=await client.auth.signInWithOAuth({provider,options:{redirectTo,skipBrowserRedirect:true,
    scopes:provider==='github'?'read:user user:email':'openid email profile'}});
   if(error||!data.url)throw new Error('Unable to start sign-in');
   if(new URL(data.url).searchParams.get('code_challenge_method')!=='s256')throw new Error('Secure PKCE unavailable');
   return data.url;
  },
  async exchange(code){
   const {data,error}=await client.auth.exchangeCodeForSession(code);
   if(error||!data.session)throw new Error('Unable to complete sign-in');
   const verified=await client.auth.getUser(data.session.access_token);
   if(verified.error||!verified.data.user?.id||verified.data.user.id!==data.session.user.id)throw new Error('Unable to verify identity');
   return {subject:verified.data.user.id,...(verified.data.user.email?{email:verified.data.user.email}:{})};
  },
  async close(){
   const {error}=await client.auth.signOut({scope:'local'});
   if(error)throw new Error('Could not revoke session');
  },
 };
}
