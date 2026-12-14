import { MAX_INDIVIDUAL_MILLI } from './quantity';
import { encode } from './codec';
import { DomainError, type LocalState, type LocalOperation, type Demand } from './types';

export function emptyState(accountId:string,householdId:string,listId:string):LocalState {
 return {accountId,householdId,listId,products:{},demands:{},purchases:{},applied:{}};
}
export function effectivePurchased(state:LocalState,demandId:string):bigint {
 return Object.values(state.purchases).filter(p=>p.demandId===demandId&&!p.reversed).reduce((sum,p)=>sum+p.quantityMilli,0n);
}
export function remaining(state:LocalState,demandId:string):bigint {
 const demand=state.demands[demandId]; if(!demand) throw new DomainError('Shopping need not found.');
 const amount=demand.requestedMilli-effectivePurchased(state,demandId); return amount>0n?amount:0n;
}
function amount(value:bigint,mode:string):void {
 if(typeof value!=='bigint'||value<=0n||value>MAX_INDIVIDUAL_MILLI||(mode==='integer'&&value%1000n!==0n)) throw new DomainError('Invalid quantity for this unit.');
}
export function reduce(state:LocalState,operation:LocalOperation):LocalState {
 if(operation.accountId!==state.accountId||operation.householdId!==state.householdId) throw new DomainError('This change belongs to another account or household.');
 if(!operation.id||!Number.isSafeInteger(operation.deviceSequence)||operation.deviceSequence<1) throw new DomainError('Invalid change identity.');
 const fingerprint=encode(operation);
 if(state.applied[operation.id]!==undefined) {
  if(state.applied[operation.id]!==fingerprint) throw new DomainError('Change ID reused with different contents.');
  return state;
 }
 const command=operation.command;
 let next:LocalState={...state,products:{...state.products},demands:{...state.demands},purchases:{...state.purchases},applied:{...state.applied,[operation.id]:fingerprint}};
 const demandFor=(id:string):Demand=>{const d=state.demands[id];if(!d||d.deleted)throw new DomainError('Shopping need not found.');return d;};
 switch(command.kind){
  case 'demand.add': {
   if(!command.demandId||state.demands[command.demandId]||command.listId!==state.listId) throw new DomainError('Invalid or duplicate shopping need.');
   if(!command.product.id||!command.product.name.trim())throw new DomainError('Choose a product.');
   amount(command.requestedMilli,command.unitId===null?'integer':command.unitMode);
   const matching=Object.values(state.demands).filter(d=>!d.deleted&&d.productId===command.product.id&&d.unitId===command.unitId);
   if(matching.some(d=>remaining(state,d.id)>0n||!command.observedCompletedDemandIds.includes(d.id)))throw new DomainError('Edit the existing need, or observe its completion before adding again.');
   next.products[command.product.id]=state.products[command.product.id]??{...command.product};
   next.demands[command.demandId]={id:command.demandId,listId:command.listId,productId:command.product.id,unitId:command.unitId,unitMode:command.unitId===null?'integer':command.unitMode,requestedMilli:command.requestedMilli,assigneeId:command.assigneeId,observedCompletedDemandIds:[...command.observedCompletedDemandIds]};
   break;
  }
  case 'demand.delete': {
   const demand = demandFor(command.demandId);
   next.demands[demand.id] = {...demand, deleted: true};
   break;
  }
  case 'demand.quantity.set': {
   const d=demandFor(command.demandId);amount(command.quantityMilli,d.unitMode);
   next.demands[d.id]={...d,requestedMilli:command.quantityMilli};break;
  }
  case 'purchase.add': {
   const d=demandFor(command.demandId);amount(command.quantityMilli,d.unitMode);
   if(!command.purchaseId||state.purchases[command.purchaseId])throw new DomainError('Purchase ID already used.');
   if(command.unitId!==d.unitId)throw new DomainError('The purchase unit does not match this shopping need.');
   next.purchases[command.purchaseId]={id:command.purchaseId,demandId:d.id,quantityMilli:command.quantityMilli,unitId:command.unitId,productName:state.products[d.productId]!.name,reversed:false,purchaserId:operation.memberGrantId};break;
  }
  case 'purchase.reverse': {
   const p=state.purchases[command.purchaseId];if(!p)throw new DomainError('Purchase not found.');
   next.purchases[p.id]={...p,reversed:true};break;
  }
 }
 return next;
}
