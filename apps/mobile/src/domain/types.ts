import type { Milli, UnitMode } from './quantity';
export type Product = {id:string;name:string;usualUnitId:string|null};
export type Demand = {id:string;listId:string;productId:string;unitId:string|null;unitMode:UnitMode;requestedMilli:Milli;assigneeId:string|null;observedCompletedDemandIds:string[];deleted?:true};
export type Purchase = {id:string;demandId:string;quantityMilli:Milli;unitId:string|null;productName:string;reversed:boolean;purchaserId:string};
export type LocalState = {accountId:string;householdId:string;listId:string;products:Record<string,Product>;demands:Record<string,Demand>;purchases:Record<string,Purchase>;applied:Record<string,string>};
export type LocalCommand =
 | {kind:'demand.add';demandId:string;listId:string;product:Product;unitId:string|null;unitMode:UnitMode;requestedMilli:Milli;assigneeId:string|null;observedCompletedDemandIds:string[]}
 | {kind:'demand.delete';demandId:string}
 | {kind:'demand.quantity.set';demandId:string;quantityMilli:Milli}
 | {kind:'purchase.add';purchaseId:string;demandId:string;quantityMilli:Milli;unitId:string|null}
 | {kind:'purchase.reverse';purchaseId:string};
export type OperationContext = {accountId:string;householdId:string;memberGrantId:string;deviceId:string};
export type LocalOperation = OperationContext & {id:string;deviceSequence:number;baseCheckpoint:string|null;dependsOn:string[];observedFieldHeads:string[];command:LocalCommand};
export class DomainError extends Error {}
