import { Text, View } from 'react-native';
export default function Index(){
 if(!__DEV__)return <View><Text>Setup unavailable. Real accounts are not enabled yet.</Text></View>;
 const Shopping=require('../src/dev/Shopping').default;
 return <Shopping/>;
}
