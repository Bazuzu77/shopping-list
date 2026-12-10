import type { LocalCommand, LocalOperation, LocalState, OperationContext } from './types';
import { DomainError } from './types';
import { remaining } from './reduce';
import { decode } from './codec';
export function createOperation(context:OperationContext,command:LocalCommand,newId:()=>string,deviceSequence:number,dependsOn:string[]=[],observedFieldHeads:string[]=[]):LocalOperation {
 return {...context,id:newId(),deviceSequence,baseCheckpoint:null,dependsOn:[...dependsOn],observedFieldHeads:[...observedFieldHeads],command};
}
/** Local-only causal frontier. A server feed will supply additional remote heads later. */
export function createLocalOperation(state:LocalState,context:OperationContext,command:LocalCommand,newId:()=>string,deviceSequence:number):LocalOperation {
 const history=Object.values(state.applied).map(payload=>decode<LocalOperation>(payload));
 const quantityWrites=(id:string)=>history.filter(op=>(op.command.kind==='demand.add'&&op.command.demandId===id)||(op.command.kind==='demand.quantity.set'&&op.command.demandId===id));
 const latestQuantity=(id:string)=>{const writes=quantityWrites(id);const superseded=new Set(writes.flatMap(op=>op.observedFieldHeads));return writes.filter(op=>!superseded.has(op.id));};
 const touches=(op:LocalOperation,id:string)=>'demandId' in op.command?op.command.demandId===id:op.command.kind==='purchase.reverse'&&state.purchases[op.command.purchaseId]?.demandId===id;
 let relevant:LocalOperation[]=[];let heads:string[]=[];
 switch(command.kind){
  case 'demand.quantity.set': relevant=latestQuantity(command.demandId);heads=relevant.map(op=>op.id);break;
  case 'demand.delete':
  case 'purchase.add': relevant=history.filter(op=>touches(op,command.demandId));break;
  case 'purchase.reverse': relevant=history.filter(op=>op.command.kind==='purchase.add'&&op.command.purchaseId===command.purchaseId);break;
  case 'demand.add':
   relevant = history.filter(op => {
    if (command.observedCompletedDemandIds.some(id => touches(op, id))) return true;
    if (op.command.kind === 'demand.add') return op.command.product.id === command.product.id;
    if (op.command.kind !== 'demand.delete') return false;
    const deleted = state.demands[op.command.demandId];
    return deleted?.deleted && deleted.productId === command.product.id && deleted.unitId === command.unitId;
   });
   break;
 }
 const observed=new Set(relevant.flatMap(op=>op.dependsOn));
 const dependencies=relevant.filter(op=>!observed.has(op.id)).map(op=>op.id);
 return createOperation(context,command,newId,deviceSequence,dependencies,heads);
}
export function purchaseRemaining(state:LocalState,demandId:string,purchaseId:string):Extract<LocalCommand,{kind:'purchase.add'}> {
 const demand=state.demands[demandId];
 if (!demand || demand.deleted) throw new DomainError('Shopping need not found.');
 const quantityMilli=remaining(state,demandId);
 if (quantityMilli===0n) throw new DomainError('Enter an explicit amount for an extra purchase.');
 return {kind:'purchase.add',purchaseId,demandId,quantityMilli,unitId:demand.unitId};
}
