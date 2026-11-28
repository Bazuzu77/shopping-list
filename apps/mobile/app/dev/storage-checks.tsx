import { useState } from 'react';
import { Button, ScrollView, Text } from 'react-native';
import { Link } from 'expo-router';
export default function StorageChecks(){
 const [result,setResult]=useState('Ready'); const [busy,setBusy]=useState(false);
 if(!__DEV__)return <Text>Development checks unavailable.</Text>;
 async function run(){
  setBusy(true);setResult('Running…');
  try{
   const {runStorageChecks}=await import('../../src/dev/storage-checks');
   const {openNativeDatabase}=await import('../../src/storage/native-database');
   const prefix=`checks-${Date.now()}-`;
   const results=await runStorageChecks(name=>openNativeDatabase(prefix+name+'.db'));
   const report='PASS: '+results.join('\nPASS: ');console.log('NATIVE_STORAGE_CHECKS '+report);setResult(report);
  }catch(error){console.error('NATIVE_STORAGE_CHECKS FAIL',error);setResult(String(error));}finally{setBusy(false);}
 }
 return <ScrollView contentContainerStyle={{padding:24,paddingTop:60,gap:16}}><Link href="/">Back to shopping</Link><Text>Real phone SQLite checks · development only</Text><Button title="Run storage checks" disabled={busy} onPress={run}/><Text selectable>{result}</Text></ScrollView>;
}
