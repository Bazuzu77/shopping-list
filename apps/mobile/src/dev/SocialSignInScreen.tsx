import { useEffect,useRef,useState } from 'react';
import { Button,Text,View } from 'react-native';
import type { SocialIdentity,SocialProvider,SocialSignIn } from '../auth/social-sign-in';

export default function SocialSignInScreen({flow,unavailable,active=true}:{flow:SocialSignIn|null;unavailable?:string;active?:boolean}){
 const [busy,setBusy]=useState(false);
 const [identity,setIdentity]=useState<SocialIdentity|null>(null);
 const [message,setMessage]=useState('');
 const generation=useRef(0);const lock=useRef(false);
 useEffect(()=>{
  ++generation.current;lock.current=false;setIdentity(null);setBusy(false);setMessage('');
  return()=>{++generation.current;void flow?.signOut();};
 },[flow,active]);
 async function start(provider:SocialProvider){
  if(!flow||!active||lock.current)return;
  lock.current=true;const request=generation.current;
  setBusy(true);setMessage('Opening sign-in…');
  const result=await flow.start(provider);
  if(request!==generation.current)return;
  lock.current=false;setBusy(false);
  if(result.kind==='signed_in'){setIdentity(result.identity);setMessage('Sign-in verified.');}
  else setMessage(result.kind==='error'?result.message:result.kind==='cancelled'?'Sign-in cancelled.':'Sign-in is already in progress.');
 }
 async function signOut(){
  if(lock.current)return;
  lock.current=true;const request=++generation.current;
  setIdentity(null);setBusy(true);
  const revoked=await flow?.signOut();
  if(request!==generation.current)return;
  lock.current=false;setBusy(false);setMessage(revoked?'Signed out.':'Cleared from this screen. The service could not confirm sign-out.');
 }
 return <View style={{padding:24,gap:16}}>
  <Text accessibilityRole="header">Test account sign-in</Text>
  <Text>This development screen tests login only. It does not open household shopping data. Your session is not saved when you leave.</Text>
  {unavailable?<Text>{unavailable}</Text>:null}
  <Button title="Continue with Google" disabled={!active||!flow||busy||!!identity} onPress={()=>void start('google')}/>
  <Button title="Continue with GitHub" disabled={!active||!flow||busy||!!identity} onPress={()=>void start('github')}/>
  {identity?<><Text>{identity.email??'Account verified (no email shared)'}</Text><Button title="Sign out" disabled={busy} onPress={()=>void signOut()}/></>:null}
  <Text accessibilityLiveRegion="polite">{message}</Text>
 </View>;
}
