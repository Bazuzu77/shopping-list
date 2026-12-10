import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Button, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Link } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { fixtureContext, fixtureHousehold, openAccountStore, type FixtureAccount } from './fixture';
import type { LocalStore } from '../storage/store';
import type { Demand, LocalCommand, LocalOperation, LocalState } from '../domain/types';
import { createLocalOperation, purchaseRemaining } from '../domain/commands';
import { remaining } from '../domain/reduce';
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
 const [expandedId,setExpandedId]=useState<string|null>(null);
 const [adding,setAdding]=useState(false);
 const [showTools,setShowTools]=useState(false);
 const savedProduct=state?Object.values(state.products).find(p=>normalized(p.name)===normalized(name)):undefined;
 // An untouched form follows the catalog; even an explicit Items choice is an override.
 const unitIndex=unitOverride??Math.max(0,units.findIndex(u=>u.id===savedProduct?.usualUnitId));
 const unit=units[unitIndex]!;const mode=editing?editing.demand.unitMode:unit.mode;
 useEffect(()=>{if(editing||adding)scrollRef.current?.scrollTo({y:0,animated:true});},[editing,adding]);
 useEffect(()=>{
  let cancelled=false;setState(null);setError('');setRetry(null);setEditing(null);setName('');setAmount('1');setUnitOverride(null);setPending(0);setCollapsed(true);setExpandedId(null);setAdding(false);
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
   const next=await store.submit(operation);setState(next);setPending((await store.pending()).length);setRetry(null);setEditing(null);setExpandedId(null);setAdding(false);setAmount('1');setName('');setUnitOverride(null);
  }catch(e){setError(`Could not confirm the save: ${String(e)}`);if(operation)setRetry(operation);}finally{lock.current=false;setBusy(false);}
 }
 function save(){
  if(!state)return;const parsed=parseQuantity(amount,mode);if(parsed.kind!=='value'){setError(parsed.kind==='rounds_to_zero'?'Choose a larger amount or smaller unit.':parsed.reason);return;}
  if(editing){void submit(editing.kind==='edit'?{kind:'demand.quantity.set',demandId:editing.demand.id,quantityMilli:parsed.milli}:{kind:'purchase.add',purchaseId:randomUUID(),demandId:editing.demand.id,unitId:editing.demand.unitId,quantityMilli:parsed.milli});return;}
  if(!name.trim()){setError('Choose or enter a product.');return;}
  const product=savedProduct??{id:randomUUID(),name:name.trim(),usualUnitId:unit.id};
  const matching=Object.values(state.demands).filter(d=>!d.deleted&&d.productId===product.id&&d.unitId===unit.id);
  const active=matching.find(d=>remaining(state,d.id)>0n);
  if(active){setAdding(false);setEditing({demand:active,kind:'edit'});setAmount(formatQuantity(active.requestedMilli));setError('This product is already on the list. Edit its requested amount here.');return;}
  void submit({kind:'demand.add',demandId:randomUUID(),listId:state.listId,product,unitId:unit.id,unitMode:unit.mode,requestedMilli:parsed.milli,assigneeId:fixtureContext(account).memberGrantId,observedCompletedDemandIds:matching.map(d=>d.id)});
 }
 const disabled=busy||!!retry;
 async function toggle(){const store=storeRef.current;if(!store||lock.current)return;lock.current=true;setBusy(true);try{await store.setPurchasedCollapsed(!collapsed);setCollapsed(!collapsed);}catch(e){setError(String(e));}finally{lock.current=false;setBusy(false);}}
 function confirmDelete(demand: Demand) {
  const product = state!.products[demand.productId]!;
  Alert.alert('Delete item?', `Remove ${product.name} from this shopping list?`, [
   {text: 'Cancel', style: 'cancel'},
   {text: 'Delete', style: 'destructive', onPress: () => void submit({kind: 'demand.delete', demandId: demand.id})},
  ]);
 }
 function row(d:Demand) {
  const left=remaining(state!,d.id);
  return <DemandRow key={d.id} demand={d} name={state!.products[d.productId]!.name}
   left={left} disabled={disabled} expanded={expandedId===d.id}
   onToggle={()=>setExpandedId(expandedId===d.id?null:d.id)}
   onBuy={()=>{setAdding(false);setEditing({demand:d,kind:'buy'});setAmount(formatQuantity(left||1000n));}}
   onEdit={()=>{setAdding(false);setEditing({demand:d,kind:'edit'});setAmount(formatQuantity(d.requestedMilli));}}
   onDelete={()=>confirmDelete(d)}
   onBuyAll={()=>void submit(purchaseRemaining(state!,d.id,randomUUID()))} />;
 }
 const demands=state?demandsInAdditionOrder(state):[];
 return <ScrollView ref={scrollRef} contentContainerStyle={{padding:20,paddingTop:52,gap:14,backgroundColor:'#f1f5ef',flexGrow:1}} keyboardShouldPersistTaps="handled">
  <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
   <View style={{flex:1,gap:3,paddingRight:12}}>
    <Text accessibilityRole="header" style={{fontSize:28,fontWeight:'700',color:'#193525'}}>{fixtureHousehold.name}</Text>
    <Text accessibilityLabel={`Participants: ${fixtureHousehold.participants.join(', ')}`}
     style={{fontSize:15,color:'#465c4c'}}>{fixtureHousehold.participants.join(' \u00b7 ')}</Text>
   </View>
   {state && <Pressable accessibilityRole="button" accessibilityLabel="Add product" disabled={disabled}
    onPress={()=>{setEditing(null);setAdding(true);setExpandedId(null);setAmount('1');}}
    style={{width:48,height:48,borderRadius:24,backgroundColor:'#234c34',alignItems:'center',justifyContent:'center'}}>
    <Text style={{fontSize:26,color:'white'}}>+</Text>
   </Pressable>}
  </View>
  {error?<Text accessibilityRole="alert" style={{color:'#9b251c'}}>{error}</Text>:null}
  {retry?<Button title="Retry the same change" disabled={busy} onPress={()=>void submit(undefined,retry)}/>:null}
  {!state?<Text>Opening local list…</Text>:<>
  {adding && <View style={{backgroundColor:'white',borderRadius:18,padding:16,gap:12}}>
   <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
    <Text style={{fontSize:21,fontWeight:'700',color:'#193525'}}>Add product</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Close add product" disabled={disabled}
     onPress={()=>{setAdding(false);setName('');setAmount('1');setUnitOverride(null);setError('');}}
     style={{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:22,backgroundColor:'#eef4ed'}}>
     <Text style={{fontSize:23,color:'#234c34'}}>{'\u00d7'}</Text>
    </Pressable>
   </View>
   <TextInput accessibilityLabel="Product name" placeholder="Product name" value={name}
    editable={!disabled} onChangeText={setName}
    style={{minHeight:50,backgroundColor:'#f6f8f5',color:'#193525',borderColor:'#d0d9d2',borderWidth:1,borderRadius:10,paddingHorizontal:12}}/>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
    {Object.values(state.products).filter(p=>normalized(p.name)!==normalized(name)&&normalized(p.name).includes(normalized(name))).slice(0,4).map(p=>
     <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={'Use '+p.name} disabled={disabled}
      onPress={()=>setName(p.name)}
      style={{minHeight:44,maxWidth:'100%',justifyContent:'center',paddingHorizontal:12,borderRadius:22,backgroundColor:'#eef4ed'}}>
      <Text numberOfLines={1} style={{color:'#234c34'}}>{p.name}</Text>
     </Pressable>)}
   </View>
   <View style={{gap:6}}>
    <Text style={{fontWeight:'600',color:'#193525'}}>Quantity</Text>
  <QuantityInput mode={mode} value={amount} disabled={disabled} onChange={value=>{if(lock.current||retry)return;setAmount(value);setError('');}}/>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
     {units.map((u,i)=><Pressable key={u.label} accessibilityRole="button" accessibilityLabel={u.label}
      accessibilityState={{selected:i===unitIndex,disabled}} disabled={disabled} onPress={()=>setUnitOverride(i)}
      style={{minHeight:44,justifyContent:'center',paddingHorizontal:12,borderRadius:22,
       backgroundColor:i===unitIndex?'#dcebdc':'#f6f8f5',borderWidth:1,borderColor:i===unitIndex?'#668873':'#d0d9d2'}}>
      <Text style={{color:'#193525',fontWeight:i===unitIndex?'700':'400'}}>{u.label}</Text>
     </Pressable>)}
    </View>
   </View>
   <Pressable accessibilityRole="button" accessibilityLabel="Add to list" disabled={disabled} onPress={save}
    style={{minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:'#234c34',opacity:disabled?0.5:1}}>
    <Text style={{color:'white',fontWeight:'700'}}>Add to list</Text>
   </Pressable>
  </View>}
  {editing && <>
  <Text style={{fontSize:20,fontWeight:'600'}}>{`${editing.kind==='history'?'Purchase history':editing.kind==='edit'?'Edit requested amount':'Buy an amount'} · ${state.products[editing.demand.productId]!.name}`}</Text>
  {editing?.kind==='history'?Object.values(state.purchases).filter(p=>p.demandId===editing.demand.id).map(p=><View key={p.id}><Text>{p.productName}: {formatQuantity(p.quantityMilli)} {p.unitId??'items'} {p.reversed?'· undone':''}</Text><Button title="Undo purchase" disabled={disabled||p.reversed} onPress={()=>void submit({kind:'purchase.reverse',purchaseId:p.id})}/></View>):<>
  <Text>Unit: {editing.demand.unitId??'items'}</Text>
  <QuantityInput mode={mode} value={amount} disabled={disabled} onChange={value=>{if(lock.current||retry)return;setAmount(value);setError('');}}/><Button title="Save amount" disabled={disabled} onPress={save}/></>}
  {editing?.kind==='edit' && Object.values(state.purchases).some(p=>p.demandId===editing.demand.id) &&
   <Button title="Purchase history" disabled={disabled} onPress={()=>setEditing({...editing,kind:'history'})}/>}
  <Button title={editing?.kind==='history'?'Back to edit':'Close editor'} disabled={disabled} onPress={()=>{
   if(editing?.kind==='history'){setEditing({...editing,kind:'edit'});return;}
   setEditing(null);setAdding(false);setAmount('1');setName('');setUnitOverride(null);
  }}/>
  </>}
  <View>{demands.filter(d=>remaining(state,d.id)>0n).map(row)}</View>
  {demands.some(d=>remaining(state,d.id)===0n) && <>
   <Pressable accessibilityRole="button" accessibilityLabel={`Purchased (${demands.filter(d=>remaining(state,d.id)===0n).length})`}
    accessibilityState={{expanded:!collapsed,disabled}} disabled={disabled} onPress={toggle}
    style={{minHeight:48,justifyContent:'center'}}>
    <Text style={{fontWeight:'600'}}>Purchased ({demands.filter(d=>remaining(state,d.id)===0n).length}) {collapsed?'+':'-'}</Text>
   </Pressable>
   {!collapsed && <View>{demands.filter(d=>remaining(state,d.id)===0n).map(row)}</View>}
  </>}
  </>}
  <Pressable accessibilityRole="button" accessibilityState={{expanded:showTools}}
   onPress={()=>setShowTools(!showTools)} style={{minHeight:44,justifyContent:'center'}}>
   <Text style={{color:'#465c4c'}}>Developer tools</Text>
  </Pressable>
  {showTools && <>
   <Text>Test account {account} / {pending} changes saved on this device</Text>
   <Button title={`Switch to ${account==='alpha'?'beta':'alpha'}`} disabled={disabled||!state}
    onPress={()=>{setState(null);setPending(0);setAccount(account==='alpha'?'beta':'alpha');}}/>
   {!disabled && <Link href="/dev/storage-checks">Run phone storage checks</Link>}
   {!disabled && <Link href="/dev/sign-in">Test Google / GitHub sign-in</Link>}
  </>}
 </ScrollView>;
}
