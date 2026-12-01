import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Button, ScrollView, Text, TextInput, View } from 'react-native';
import { Link } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { fixtureContext, openAccountStore, type FixtureAccount } from './fixture';
import type { LocalStore } from '../storage/store';
import type { Demand, LocalCommand, LocalOperation, LocalState } from '../domain/types';
import { createLocalOperation, purchaseRemaining } from '../domain/commands';
import { effectivePurchased, remaining } from '../domain/reduce';
import { demandsInAdditionOrder } from '../domain/selectors';
import { formatQuantity, parseQuantity, type UnitMode } from '../domain/quantity';
import { QuantityInput } from '../components/QuantityInput';
import { DemandRow } from '../components/DemandRow';
const units:{id:string|null;label:string;mode:UnitMode}[]=[{id:null,label:'Items',mode:'integer'},{id:'carton',label:'Cartons',mode:'integer'},{id:'litre',label:'Litres',mode:'decimal'},{id:'kg',label:'Kg',mode:'decimal'}];
const normalized=(text:string)=>text.trim().replace(/\s+/g,' ').toLocaleLowerCase();
export default function Shopping(){
 const [account,setAccount]=useState<FixtureAccount>('alpha');
 const storeRef=useRef<LocalStore|null>(null);const lock=useRef(false);
 const scrollRef=useRef<ComponentRef<typeof ScrollView>|null>(null);
 const [state,setState]=useState<LocalState|null>(null);const [pending,setPending]=useState(0);
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [retry,setRetry]=useState<LocalOperation|null>(null);
 const [collapsed,setCollapsed]=useState(true);const [name,setName]=useState('');const [unitOverride,setUnitOverride]=useState<number|null>(null);const [amount,setAmount]=useState('1');
 const [editing,setEditing]=useState<{demand:Demand;kind:'edit'|'buy'|'history'}|null>(null);
 const savedProduct=state?Object.values(state.products).find(p=>normalized(p.name)===normalized(name)):undefined;
 // An untouched form follows the catalog; even an explicit Items choice is an override.
 const unitIndex=unitOverride??Math.max(0,units.findIndex(u=>u.id===savedProduct?.usualUnitId));
 const unit=units[unitIndex]!;const mode=editing?editing.demand.unitMode:unit.mode;
 useEffect(()=>{if(editing)scrollRef.current?.scrollTo({y:0,animated:true});},[editing]);
 useEffect(()=>{
  let cancelled=false;setState(null);setError('');setRetry(null);setEditing(null);setName('');setAmount('1');setUnitOverride(null);setPending(0);setCollapsed(true);
  openAccountStore(account).then(async store=>{
   if(cancelled){await store.close();return;}
   storeRef.current=store;
   const [data,queue,preference]=await Promise.all([store.read(),store.pending(),store.purchasedCollapsed()]);
   if(!cancelled){setState(data);setPending(queue.length);setCollapsed(preference);}
  }).catch(e=>{if(!cancelled)setError(String(e));});
  return()=>{cancelled=true;const old=storeRef.current;storeRef.current=null;void old?.close();};
 },[account]);
 async function submit(command?:LocalCommand,existing?:LocalOperation){
  const store=storeRef.current;if(!store||lock.current)return;
  lock.current=true;setBusy(true);setError('');let operation=existing;
  try{
   operation??=createLocalOperation(state!,fixtureContext(account),command!,randomUUID,await store.nextSequence());
   const next=await store.submit(operation);setState(next);setPending((await store.pending()).length);setRetry(null);setEditing(null);setAmount('1');setName('');setUnitOverride(null);
  }catch(e){setError(`Could not confirm the save: ${String(e)}`);if(operation)setRetry(operation);}finally{lock.current=false;setBusy(false);}
 }
 function save(){
  if(!state)return;const parsed=parseQuantity(amount,mode);if(parsed.kind!=='value'){setError(parsed.kind==='rounds_to_zero'?'Choose a larger amount or smaller unit.':parsed.reason);return;}
  if(editing){void submit(editing.kind==='edit'?{kind:'demand.quantity.set',demandId:editing.demand.id,quantityMilli:parsed.milli}:{kind:'purchase.add',purchaseId:randomUUID(),demandId:editing.demand.id,unitId:editing.demand.unitId,quantityMilli:parsed.milli});return;}
  if(!name.trim()){setError('Choose or enter a product.');return;}
  const product=savedProduct??{id:randomUUID(),name:name.trim(),usualUnitId:unit.id};
  const matching=Object.values(state.demands).filter(d=>d.productId===product.id&&d.unitId===unit.id);
  const active=matching.find(d=>remaining(state,d.id)>0n);
  if(active){setEditing({demand:active,kind:'edit'});setAmount(formatQuantity(active.requestedMilli));setError('This product is already on the list. Edit its requested amount here.');return;}
  void submit({kind:'demand.add',demandId:randomUUID(),listId:state.listId,product,unitId:unit.id,unitMode:unit.mode,requestedMilli:parsed.milli,assigneeId:fixtureContext(account).memberGrantId,observedCompletedDemandIds:matching.map(d=>d.id)});
 }
 const disabled=busy||!!retry;
 async function toggle(){const store=storeRef.current;if(!store||lock.current)return;lock.current=true;setBusy(true);try{await store.setPurchasedCollapsed(!collapsed);setCollapsed(!collapsed);}catch(e){setError(String(e));}finally{lock.current=false;setBusy(false);}}
 function row(d:Demand){return <DemandRow key={d.id} demand={d} name={state!.products[d.productId]!.name} bought={effectivePurchased(state!,d.id)} left={remaining(state!,d.id)} disabled={disabled} onBuy={()=>void submit(purchaseRemaining(state!,d.id,randomUUID()))} onEdit={()=>{setEditing({demand:d,kind:'edit'});setAmount(formatQuantity(d.requestedMilli));}} onManual={()=>{setEditing({demand:d,kind:'buy'});setAmount(formatQuantity(remaining(state!,d.id)||1000n));}} onHistory={()=>setEditing({demand:d,kind:'history'})}/>;}
 const demands=state?demandsInAdditionOrder(state):[];
 return <ScrollView ref={scrollRef} contentContainerStyle={{padding:20,paddingTop:52,gap:14,backgroundColor:'#f1f5ef',flexGrow:1}} keyboardShouldPersistTaps="handled">
  <Text style={{fontSize:28,fontWeight:'700'}}>Shopping</Text><Text>Development only · test account {account}</Text><Button title={`Switch to ${account==='alpha'?'beta':'alpha'}`} disabled={disabled||!state} onPress={()=>{setState(null);setPending(0);setAccount(account==='alpha'?'beta':'alpha');}}/>{state?<Text>{pending} changes saved on this device · sharing is not connected</Text>:null}
  {error?<Text accessibilityRole="alert" style={{color:'#9b251c'}}>{error}</Text>:null}
  {retry?<Button title="Retry the same change" disabled={busy} onPress={()=>void submit(undefined,retry)}/>:null}
  {!state?<Text>Opening local list…</Text>:<>
  <Text style={{fontSize:20,fontWeight:'600'}}>{editing?`${editing.kind==='history'?'Purchase history':editing.kind==='edit'?'Edit requested amount':'Buy an amount'} · ${state.products[editing.demand.productId]!.name}`:'Add a product'}</Text>
  {editing?.kind==='history'?Object.values(state.purchases).filter(p=>p.demandId===editing.demand.id).map(p=><View key={p.id}><Text>{p.productName}: {formatQuantity(p.quantityMilli)} {p.unitId??'items'} {p.reversed?'· undone':''}</Text><Button title="Undo purchase" disabled={disabled||p.reversed} onPress={()=>void submit({kind:'purchase.reverse',purchaseId:p.id})}/></View>):<>
  {!editing?<><TextInput accessibilityLabel="Product name" placeholder="Product name" value={name} editable={!disabled} onChangeText={setName} style={{backgroundColor:'white',padding:12,borderWidth:1,borderRadius:8}}/>
  {Object.values(state.products).filter(p=>!name||normalized(p.name).includes(normalized(name))).map(p=><Button key={p.id} title={`Use ${p.name}`} disabled={disabled} onPress={()=>setName(p.name)}/>)}
  <View style={{flexDirection:'row',flexWrap:'wrap'}}>{units.map((u,i)=><Button key={u.label} title={`${i===unitIndex?'✓ ':''}${u.label}`} disabled={disabled} onPress={()=>setUnitOverride(i)}/>)}</View></>:<Text>Unit: {editing.demand.unitId??'items'}</Text>}
  <QuantityInput mode={mode} value={amount} disabled={disabled} onChange={value=>{if(lock.current||retry)return;setAmount(value);setError('');}}/><Button title={editing?'Save amount':'Add to list'} disabled={disabled} onPress={save}/></>}
  {editing?<Button title="Close editor" disabled={disabled} onPress={()=>{setEditing(null);setAmount('1');}}/>:null}
  <Text style={{fontSize:20,fontWeight:'600'}}>To buy</Text>{demands.filter(d=>remaining(state,d.id)>0n).map(row)}
  <Button title={`${collapsed?'Show':'Hide'} Purchased (${demands.filter(d=>remaining(state,d.id)===0n).length})`} disabled={disabled} onPress={toggle}/>{!collapsed?demands.filter(d=>remaining(state,d.id)===0n).map(row):null}
  </>}
  {!disabled?<Link href="/dev/storage-checks">Run phone storage checks</Link>:null}
  {!disabled?<Link href="/dev/sign-in">Test Google / GitHub sign-in</Link>:null}
 </ScrollView>;
}
