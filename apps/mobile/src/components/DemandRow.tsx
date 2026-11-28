import { Button, Text, View } from 'react-native';
import { formatQuantity } from '../domain/quantity';
import type { Demand } from '../domain/types';
export function DemandRow({demand,name,bought,left,disabled,onBuy,onEdit,onManual,onHistory}:{demand:Demand;name:string;bought:bigint;left:bigint;disabled:boolean;onBuy:()=>void;onEdit:()=>void;onManual:()=>void;onHistory:()=>void}) {
 return <View style={{padding:14,gap:8,borderWidth:1,borderColor:'#d0d9d2',borderRadius:12,backgroundColor:'white'}}><Text style={{fontSize:20,fontWeight:'600'}}>{name}</Text><Text>{formatQuantity(left)} {demand.unitId??'items'} remaining · {formatQuantity(bought)} bought / {formatQuantity(demand.requestedMilli)} requested</Text>{bought>demand.requestedMilli?<Text>Extra bought: {formatQuantity(bought-demand.requestedMilli)}</Text>:null}<Button title="Buy remaining" disabled={disabled||left===0n} onPress={onBuy}/><View style={{flexDirection:'row',justifyContent:'space-between'}}><Button title="Edit amount" disabled={disabled} onPress={onEdit}/><Button title="Buy amount" disabled={disabled} onPress={onManual}/><Button title="History" disabled={disabled} onPress={onHistory}/></View></View>;
}
