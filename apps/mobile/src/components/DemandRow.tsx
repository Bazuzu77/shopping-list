import { Pressable, Text, View } from 'react-native';
import { formatQuantity } from '../domain/quantity';
import type { Demand } from '../domain/types';

type Props = {
 demand: Demand;
 name: string;
 left: bigint;
 expanded: boolean;
 disabled: boolean;
 onToggle: () => void;
 onBuy: () => void;
 onEdit: () => void;
 onDelete: () => void;
 onBuyAll: () => void;
};

export function DemandRow({demand, name, left, expanded, disabled, onToggle, onBuy, onEdit, onDelete, onBuyAll}: Props) {
 const quantity = left === 0n ? 'Purchased' : `${formatQuantity(left)} ${demand.unitId ?? (left === 1000n ? 'item' : 'items')}`;
 const actions = [
  {label: 'Buy', icon: '🧺', badge: '+', caption: 'Buy', onPress: onBuy},
  {label: 'Edit', icon: '✎', onPress: onEdit},
  {label: 'Delete', icon: '🗑︎', onPress: onDelete},
  {label: 'Buy all', icon: '🧺', badge: '✓', caption: 'Buy all', onPress: onBuyAll},
 ];

 return <View style={{borderBottomWidth: 1, borderColor: '#d0d9d2'}}>
  <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${quantity}`}
   accessibilityState={{expanded, disabled}} disabled={disabled} onPress={onToggle}
   style={{minHeight: 52, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12}}>
   <Text style={{flex: 1, fontSize: 18, fontWeight: '600'}}>{name}</Text>
   <Text style={{color: '#465c4c'}}>{quantity}</Text>
  </Pressable>
  {expanded && <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 10}}>
   {actions.map(action => {
    const unavailable = disabled || (action.label === 'Buy all' && left === 0n);
    const color = action.label === 'Delete' ? '#9b251c' : '#234c34';
    return <Pressable key={action.label} accessibilityRole="button"
     accessibilityLabel={`${action.label} ${name}`} accessibilityState={{disabled: unavailable}}
     disabled={unavailable} onPress={action.onPress}
     style={{minWidth: 48, minHeight: 48, paddingHorizontal: 8, flexDirection: 'row', gap: 5,
      alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#e4ede3',
      opacity: unavailable ? 0.45 : 1}}>
     <Text accessible={false} style={{color, fontSize: 21}}>{action.icon}</Text>
     {action.badge && <Text accessible={false} style={{color, fontWeight: '700'}}>{action.badge}</Text>}
     {action.caption && <Text style={{color, fontWeight: '600'}}>{action.caption}</Text>}
    </Pressable>;
   })}
  </View>}
 </View>;
}
