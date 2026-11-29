import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { emptyState, reduce } from '../domain/reduce';
import { createOperation } from '../domain/commands';
import type { LocalOperation, LocalState } from '../domain/types';

const fixtures=vi.hoisted(()=>({open:vi.fn(),id:0}));
vi.mock('react-native',()=>({Button:'Button',ScrollView:'ScrollView',Text:'Text',TextInput:'TextInput',View:'View'}));
vi.mock('expo-router',()=>({Link:'Link'}));
vi.mock('expo-crypto',()=>({randomUUID:()=>`test-${++fixtures.id}`}));
vi.mock('./fixture',()=>({openAccountStore:fixtures.open,fixtureContext:()=>({accountId:'alpha',householdId:'house',memberGrantId:'member',deviceId:'device'})}));
import Shopping from './Shopping';

Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const context={accountId:'alpha',householdId:'house',memberGrantId:'member',deviceId:'device'};
let screen:ReactTestRenderer;
let state:LocalState;
let operations:LocalOperation[];
let submit:ReturnType<typeof vi.fn<(operation:LocalOperation)=>Promise<LocalState>>>;
beforeEach(()=>{
 fixtures.id=0;operations=[];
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
function button(title:string){return screen.root.findAll(node=>String(node.type)==='Button'&&node.props.title===title)[0]!;}
async function press(title:string){await act(async()=>button(title).props.onPress());}
async function type(label:string,value:string){await act(async()=>input(label).props.onChangeText(value));}

it('freezes the purchase amount during a save and failed-save retry, preserving the same operation',async()=>{
 await mount();await press('Buy amount');await type('Amount','0.5');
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
 expect(input('Amount').props.editable).toBe(true);
});

it('typing an exact saved name applies its usual unit and edits the existing need',async()=>{
 await mount();await type('Product name','  mILk  ');
 expect(button('✓ Litres')).toBeDefined();
 await press('Add to list');
 expect(submit).not.toHaveBeenCalled();
 expect(input('Amount').props.value).toBe('2');
 expect(button('Save amount')).toBeDefined();
});

it.each(['before','after'])('preserves an explicit unit override selected %s typing a saved name',async when=>{
 await mount();
 if(when==='before')await press('Cartons');
 await type('Product name','Milk');
 if(when==='after')await press('Cartons');
 await press('Add to list');
 expect(operations[0]?.command).toMatchObject({kind:'demand.add',product:{id:'milk'},unitId:'carton'});
 expect(state.products.milk?.usualUnitId).toBe('litre');
});

it('a completed saved product starts a fresh need with its usual unit and decimal validation',async()=>{
 state=reduce(state,createOperation(context,{kind:'purchase.add',purchaseId:'old-purchase',demandId:'milk-demand',quantityMilli:2000n,unitId:'litre'},()=> 'old-buy',2));
 await mount();await type('Product name','Milk');await type('Amount','0.5');await press('Add to list');
 expect(operations[0]?.command).toMatchObject({kind:'demand.add',unitId:'litre',requestedMilli:500n,observedCompletedDemandIds:['milk-demand']});
});

it('an explicit Items choice overrides a saved decimal unit',async()=>{
 await mount();await press('✓ Items');await type('Product name','Milk');await press('Add to list');
 expect(operations[0]?.command).toMatchObject({kind:'demand.add',unitId:null,unitMode:'integer'});
 expect(state.products.milk?.usualUnitId).toBe('litre');
});

it('resets the one-entry override after saving, including the saved-product selection path',async()=>{
 await mount();await press('Cartons');await press('Use Milk');await press('Add to list');
 expect(operations[0]?.command).toMatchObject({kind:'demand.add',unitId:'carton'});
 await press('Use Milk');
 expect(button('✓ Litres')).toBeDefined();
 await press('Add to list');
 expect(operations).toHaveLength(1);
 expect(input('Amount').props.value).toBe('2');
});
