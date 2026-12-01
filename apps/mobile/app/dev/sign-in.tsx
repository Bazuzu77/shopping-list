import { Text,View } from 'react-native';
export default function SignInRoute(){
 if(!__DEV__)return <View><Text>Development screen unavailable.</Text></View>;
 const Screen=require('../../src/dev/NativeSignIn').default;
 return <Screen/>;
}
