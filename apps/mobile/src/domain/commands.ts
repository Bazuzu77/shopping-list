import type { LocalCommand, LocalOperation, LocalState, OperationContext } from './types';
import { DomainError } from './types';
import { remaining } from './reduce';
export function createOperation(context:OperationContext,command:LocalCommand,newId:()=>string,deviceSequence:number,dependsOn:string[]=[]):LocalOperation {
 return {...context,id:newId(),deviceSequence,baseCheckpoint:null,dependsOn,observedFieldHeads:[...dependsOn],command};
}
export function purchaseRemaining(state:LocalState,demandId:string,purchaseId:string):Extract<LocalCommand,{kind:'purchase.add'}> {
 const demand=state.demands[demandId];
 if (!demand) throw new DomainError('Shopping need not found.');
 const quantityMilli=remaining(state,demandId);
 if (quantityMilli===0n) throw new DomainError('Enter an explicit amount for an extra purchase.');
 return {kind:'purchase.add',purchaseId,demandId,quantityMilli,unitId:demand.unitId};
}
