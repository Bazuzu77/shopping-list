import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { emptyState, reduce } from '../domain/reduce';
import { createOperation } from '../domain/commands';
import type { LocalOperation, LocalState } from '../domain/types';

const fixtures=vi.hoisted(()=>({open:vi.fn(),alert:vi.fn(),id:0}));
vi.mock('react-native',()=>({Alert:{alert:fixtures.alert},Button:'Button',Pressable:'Pressable',ScrollView:'ScrollView',Text:'Text',TextInput:'TextInput',View:'View'}));
vi.mock('expo-router',()=>({Link:'Link'}));
vi.mock('expo-crypto',()=>({randomUUID:()=>`test-${++fixtures.id}`}));
vi.mock('./fixture',()=>({openAccountStore:fixtures.open,fixtureHousehold:{name:"Family shopping",participants:["Alpha","Beta"]},fixtureContext:()=>({accountId:'alpha',householdId:'house',memberGrantId:'member',deviceId:'device'})}));
import Shopping from './Shopping';

Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const context={accountId:'alpha',householdId:'house',memberGrantId:'member',deviceId:'device'};
let screen:ReactTestRenderer;
let state:LocalState;
let operations:LocalOperation[];
let submit:ReturnType<typeof vi.fn<(operation:LocalOperation)=>Promise<LocalState>>>;
beforeEach(()=>{
 fixtures.id=0;fixtures.alert.mockClear();operations=[];
 state=reduce(emptyState('alpha','house','list'),createOperation(context,{
  kind:'demand.add',demandId:'milk-demand',listId:'list',product:{id:'milk',name:'Milk',usualUnitId:'litre'},
  unitId:'litre',unitMode:'decimal',requestedMilli:2000n,assigneeId:'member',observedCompletedDemandIds:[],
 },()=> 'initial',1));
 submit=vi.fn(async operation=>{state=reduce(state,operation);operations.push(operation);return state;});
 fixtures.open.mockResolvedValue({read:async()=>state,pending:async()=>operations,purchasedCollapsed:async()=>true,
  nextSequence:async()=>Object.keys(state.applied).length+1,submit,close:async()=>{},setPurchasedCollapsed:async()=>{}});
});
afterEach(async()=>{if(screen)await act(async()=>screen.unmount());});
async function mount(){await act(async()=>{screen=create(createElement(Shopping));});}
// Native host views are replaced by named hosts; React still runs the real hooks and components.
function input(label:string){return screen.root.findAll(node=>String(node.type)==='TextInput'&&node.props.accessibilityLabel===label)[0]!;}
function button(title:string){return screen.root.findAll(node=>(String(node.type)==='Button'&&node.props.title===title)||(String(node.type)==='Pressable'&&node.props.accessibilityLabel===title))[0]!;}
async function press(title:string){await act(async()=>button(title).props.onPress());}
async function type(label:string,value:string){await act(async()=>input(label).props.onChangeText(value));}

it('freezes the purchase amount during a save and failed-save retry, preserving the same operation',async()=>{
 await mount();await press('Milk, 2 litre');await press('Buy Milk');await type('Amount','0.5');
 let rejectSave!:(error:Error)=>void;
 submit.mockImplementationOnce(()=>new Promise((_,reject)=>{rejectSave=reject;}));
 await press('Save amount');
 expect(input('Amount').props.editable).toBe(false);
 await type('Amount','1');
 expect(input('Amount').props.value).toBe('0.5');
 await act(async()=>rejectSave(new Error('Temporary storage failure')));
 expect(input('Amount').props.editable).toBe(false);
 await type('Amount','1');
 expect(input('Amount').props.value).toBe('0.5');
 const original=submit.mock.calls[0]![0];
 await press('Retry the same change');
 expect(submit.mock.calls[1]![0]).toBe(original);
 expect(Object.values(state.purchases)[0]?.quantityMilli).toBe(500n);
 expect(input('Amount')).toBeUndefined();
});

it('typing an exact saved name applies its usual unit and edits the existing need',async()=>{
 await mount();await press('Add product');await type('Product name','  mILk  ');
 expect(button('Litres').props.accessibilityState.selected).toBe(true);
 await press('Add to list');
 expect(submit).not.toHaveBeenCalled();
 expect(input('Amount').props.value).toBe('2');
 expect(button('Save amount')).toBeDefined();
});

it.each(['before','after'])('preserves an explicit unit override selected %s typing a saved name',async when=>{
 await mount();await press('Add product');
 if(when==='before')await press('Cartons');
 await type('Product name','Milk');
 if(when==='after')await press('Cartons');
 await press('Add to list');
 expect(operations[0]?.command).toMatchObject({kind:'demand.add',product:{id:'milk'},unitId:'carton'});
 expect(state.products.milk?.usualUnitId).toBe('litre');
});

it('a completed saved product starts a fresh need with its usual unit and decimal validation',async()=>{
 state=reduce(state,createOperation(context,{kind:'purchase.add',purchaseId:'old-purchase',demandId:'milk-demand',quantityMilli:2000n,unitId:'litre'},()=> 'old-buy',2));
 await mount();await press('Add product');await type('Product name','Milk');await type('Amount','0.5');await press('Add to list');
 expect(operations[0]?.command).toMatchObject({kind:'demand.add',unitId:'litre',requestedMilli:500n,observedCompletedDemandIds:['milk-demand']});
});

it('an explicit Items choice overrides a saved decimal unit',async()=>{
 await mount();await press('Add product');await press('Items');await type('Product name','Milk');await press('Add to list');
 expect(operations[0]?.command).toMatchObject({kind:'demand.add',unitId:null,unitMode:'integer'});
 expect(state.products.milk?.usualUnitId).toBe('litre');
});

it('resets the one-entry override after saving, including the saved-product selection path',async()=>{
 await mount();await press('Add product');await press('Cartons');await press('Use Milk');await press('Add to list');
 expect(operations[0]?.command).toMatchObject({kind:'demand.add',unitId:'carton'});
 await press('Add product');await press('Use Milk');
 expect(button('Litres').props.accessibilityState.selected).toBe(true);
 await press('Add to list');
 expect(operations).toHaveLength(1);
 expect(input('Amount').props.value).toBe('2');
});

it.each([500n, 2000n])('deletes a need with %s bought and lets the saved product start a fresh need', async quantityMilli => {
 state = reduce(state, createOperation(context, {
  kind: 'purchase.add', purchaseId: 'old-purchase', demandId: 'milk-demand', quantityMilli, unitId: 'litre',
 }, () => 'old-buy', 2));
 await mount();
 if (quantityMilli === 2000n) await press('Purchased (1)');
 await press(quantityMilli === 2000n ? 'Milk, Purchased' : 'Milk, 1.5 litre');
 expect(button('Delete Milk')).toBeDefined();
 await press('Delete Milk');
 expect(submit).not.toHaveBeenCalled();
 const actions = fixtures.alert.mock.lastCall?.[2];
 await act(async () => actions.find((action: {text: string}) => action.text === 'Delete').onPress());
 expect(button('Delete Milk')).toBeUndefined();
 expect(state.purchases['old-purchase']?.quantityMilli).toBe(quantityMilli);
 await act(async () => screen.unmount());
 await mount();
 expect(button('Delete Milk')).toBeUndefined();
 expect(button('Purchased (0)')).toBeUndefined();
 await press('Add product');await press('Use Milk');
 await press('Add to list');
 expect(operations[1]?.command).toMatchObject({kind: 'demand.add', product: {id: 'milk'}, unitId: 'litre'});
 await press('Milk, 1 litre');
 expect(button('Buy all Milk').props.disabled).toBe(false);
});

it('reveals actions on tap, buys the remaining amount, and offers undo under Edit', async () => {
 await mount();
 expect(screen.root.findAllByProps({accessibilityLabel:'Participants: Alpha, Beta'})).toHaveLength(1);
 expect(button('Buy all Milk')).toBeUndefined();
 expect(button('Purchase history')).toBeUndefined();
 await press('Milk, 2 litre');
 await press('Buy Milk');
 await type('Amount','0.5');
 await press('Save amount');
 await press('Milk, 1.5 litre');
 await press('Buy all Milk');
 expect(operations[1]?.command).toMatchObject({kind:'purchase.add',demandId:'milk-demand',quantityMilli:1500n});
 await press('Purchased (1)');
 await press('Milk, Purchased');
 expect(button('Buy all Milk').props.disabled).toBe(true);
 await press('Edit Milk');
 await press('Purchase history');
 await press('Undo purchase');
 expect(button('Milk, 0.5 litre')).toBeDefined();
});
