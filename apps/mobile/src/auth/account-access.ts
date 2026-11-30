/** Values supplied by a trusted identity/application-session adapter, never by email input. */
export type AccountIdentity = Readonly<{issuer:string;subject:string;accountId:string}>;
export type VerifiedSession = AccountIdentity & Readonly<{expiresAt:number}>;
export type RevalidationResult =
 | {kind:'valid';session:VerifiedSession}
 | {kind:'unavailable'|'expired'|'revoked'};
export type AccessLease = Readonly<{
 identity:AccountIdentity;
 assertLocal():void;
 assertSharing():void;
 signOut(pendingCount:number,confirmed?:boolean):'confirmation_required'|'signed_out'|'stale';
}>;
export class AccountAccessError extends Error {}
const matches=(a:AccountIdentity,b:AccountIdentity)=>a.issuer===b.issuer&&a.subject===b.subject&&a.accountId===b.accountId;

/** In-memory policy only. Credential verification, persistence and household checks are separate. */
export class AccountAccess {
 private session:VerifiedSession|null=null;
 private generation=0;
 private request=0;
 private sharingVerified=false;
 constructor(private readonly now:()=>number=Date.now){}

 private validate(session:VerifiedSession){
  if(!session.issuer?.trim()||!session.subject?.trim()||!session.accountId?.trim()||!Number.isFinite(session.expiresAt)||session.expiresAt<0){
   throw new AccountAccessError('Invalid account session.');
  }
 }
 private replace(session:VerifiedSession|null,sharingVerified:boolean){
  this.generation++;this.request++;
  this.session=session?Object.freeze({...session}):null;
  this.sharingVerified=sharingVerified;
 }
 signIn(session:VerifiedSession):void {
  this.validate(session);
  if(session.expiresAt<=this.now())throw new AccountAccessError('Sign in with a current session.');
  this.replace(session,true);
 }
 /** Only restore metadata from protected storage after checking the durable signed-out marker. */
 restore(session:VerifiedSession):void {
  this.validate(session);this.replace(session,false);
 }
 private signOut(generation:number,pendingCount:number,confirmed=false):'confirmation_required'|'signed_out'|'stale' {
  if(!Number.isSafeInteger(pendingCount)||pendingCount<0)throw new AccountAccessError('Invalid pending-change count.');
  if(generation!==this.generation||!this.session)return 'stale';
  if(this.session&&pendingCount>0&&!confirmed)return 'confirmation_required';
  this.replace(null,false);return 'signed_out';
 }
 lease(identity:AccountIdentity):AccessLease {
  const bound=Object.freeze({...identity});const generation=this.generation;
  const assertLocal=()=>{
   if(generation!==this.generation||!this.session||!matches(this.session,bound))throw new AccountAccessError('Sign in to this account to use its saved data.');
  };
  assertLocal();
  return Object.freeze({identity:bound,assertLocal,signOut:(pendingCount:number,confirmed=false)=>this.signOut(generation,pendingCount,confirmed),assertSharing:()=>{
   assertLocal();
   if(!this.sharingVerified||this.session!.expiresAt<=this.now())throw new AccountAccessError('Check account access before sharing changes.');
  }});
 }
 beginRevalidation():(result:RevalidationResult)=>boolean {
  if(!this.session)throw new AccountAccessError('No signed-in account to check.');
  const identity={...this.session};const generation=this.generation;const request=++this.request;
  this.sharingVerified=false;let consumed=false;
  return result=>{
   if(consumed||generation!==this.generation||request!==this.request)return false;
   consumed=true;
   if(result.kind==='revoked'){this.replace(null,false);return true;}
   if(result.kind==='valid'){
    if(!matches(result.session,identity)){
     this.replace(null,false);throw new AccountAccessError('The renewed session belongs to a different account.');
    }
    this.validate(result.session);
    this.session=Object.freeze({...result.session});
    this.sharingVerified=result.session.expiresAt>this.now();
   }
   return true;
  };
 }
}
