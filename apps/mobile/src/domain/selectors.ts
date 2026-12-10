import { decode } from './codec';
import type { LocalOperation,LocalState } from './types';
/** This local slice has one device; shared list order needs the later server contract. */
export function demandsInAdditionOrder(state:LocalState) {
 const sequence=new Map<string,number>();
 for(const payload of Object.values(state.applied)){
  const operation=decode<LocalOperation>(payload);
  if(operation.command.kind==='demand.add')sequence.set(operation.command.demandId,operation.deviceSequence);
 }
 return Object.values(state.demands).filter(demand => !demand.deleted).sort((a,b)=>(sequence.get(a.id)??0)-(sequence.get(b.id)??0)||a.id.localeCompare(b.id));
}
