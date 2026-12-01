import { useCallback,useMemo,useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import { CryptoDigestAlgorithm,digest,getRandomValues } from 'expo-crypto';
import { SocialSignIn } from '../auth/social-sign-in';
import { createSupabaseAttempt,readAuthConfig } from '../auth/supabase-sign-in';
import SocialSignInScreen from './SocialSignInScreen';

// Supply the two WebCrypto operations used by the SDK through Expo's native crypto.
// Do not replace browser WebCrypto or implement hashing/randomness ourselves.
function nativeCrypto(){
 const target=globalThis as unknown as {crypto?:{getRandomValues?:unknown;subtle?:{digest?:unknown}}};
 target.crypto??={};
 target.crypto.getRandomValues??=getRandomValues;
 target.crypto.subtle??={};
 target.crypto.subtle.digest??=(algorithm:string,data:BufferSource)=>{
  if(algorithm!=='SHA-256')throw new Error('Unsupported digest');
  return digest(CryptoDigestAlgorithm.SHA256,data);
 };
}
export default function NativeSignIn(){
 const [active,setActive]=useState(false);
 useFocusEffect(useCallback(()=>{setActive(true);return()=>setActive(false);},[]));
 const setup=useMemo(()=>{
  if(Platform.OS==='web'||Constants.appOwnership==='expo')return {flow:null,unavailable:'Use an Android or iOS development build to test sign-in.'};
  const config=readAuthConfig(process.env.EXPO_PUBLIC_SUPABASE_URL,process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  if(!config)return {flow:null,unavailable:'Configure the test sign-in service first. See the social sign-in setup guide.'};
  nativeCrypto();
  return {flow:new SocialSignIn(()=>createSupabaseAttempt(config),WebBrowser.openAuthSessionAsync,'household-shopping-dev://dev/sign-in')};
 },[]);
 return <SocialSignInScreen {...setup} active={active}/>;
}
