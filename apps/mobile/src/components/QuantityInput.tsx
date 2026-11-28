import { Text, TextInput, View } from 'react-native';
import { parseQuantity, type UnitMode } from '../domain/quantity';
export function QuantityInput({mode,value,onChange}:{mode:UnitMode;value:string;onChange:(value:string)=>void}) {
 const result=parseQuantity(value,mode);
 return <View><TextInput accessibilityLabel="Amount" value={value} onChangeText={onChange} keyboardType="decimal-pad" style={{borderWidth:1,borderColor:'#86958b',padding:10,borderRadius:8}}/>{result.kind==='rounds_to_zero'?<Text>That rounds to zero. Enter a larger amount or choose a smaller unit.</Text>:result.kind==='invalid'&&value!==''?<Text>{result.reason}</Text>:null}</View>;
}
