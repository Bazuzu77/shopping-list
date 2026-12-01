export type SocialProvider = 'google' | 'github';
export type SocialIdentity = { subject:string; email?:string };
export interface SignInAttempt {
 authorize(provider:SocialProvider, redirect:string):Promise<string>;
 exchange(code:string):Promise<SocialIdentity>;
 close():Promise<void>;
}
export type SignInResult = {kind:'signed_in';identity:SocialIdentity} | {kind:'busy'|'cancelled'} | {kind:'error';message:string};
const failure:SignInResult={kind:'error',message:'Sign-in could not be completed. Please try again.'};

/** Owns one browser attempt at a time. Never exposes credentials to the UI. */
export class SocialSignIn {
 private generation=0;
 private busy=false;
 private current:SignInAttempt|null=null;
 constructor(private createAttempt:()=>SignInAttempt,
  private browser:(url:string,redirect:string)=>Promise<{type:string;url?:string}>,private redirect:string){}

 async start(provider:SocialProvider):Promise<SignInResult>{
  if(this.busy||this.current)return {kind:'busy'};
  this.busy=true;
  const generation=++this.generation;
  let attempt:SignInAttempt|null=null;
  let keep=false;
  try{
   attempt=this.createAttempt();
   const url=await attempt.authorize(provider,this.redirect);
   if(generation!==this.generation)return {kind:'cancelled'};
   const result=await this.browser(url,this.redirect);
   if(generation!==this.generation||result.type!=='success')return {kind:'cancelled'};
   const returned=new URL(result.url!);const expected=new URL(this.redirect);
   if(returned.protocol!==expected.protocol||returned.host!==expected.host||returned.pathname!==expected.pathname||
    returned.username||returned.password||returned.hash||returned.searchParams.has('error')||
    returned.searchParams.getAll('code').length!==1)throw new Error('Invalid callback');
   const code=returned.searchParams.get('code');if(!code?.trim())throw new Error('Missing code');
   const identity=await attempt.exchange(code);
   if(generation!==this.generation)return {kind:'cancelled'};
   this.current=attempt;keep=true;
   return {kind:'signed_in',identity};
  }catch{return generation===this.generation?failure:{kind:'cancelled'};}
  finally{
   if(attempt&&!keep)await attempt.close().catch(()=>{});
   this.busy=false;
  }
 }
 async signOut():Promise<boolean>{
  ++this.generation;
  const current=this.current;this.current=null;
  if(!current)return true;
  try{await current.close();return true;}catch{return false;}
 }
}
