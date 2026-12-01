import { createElement } from 'react';
import { act,create,type ReactTestRenderer } from 'react-test-renderer';
import { afterEach,expect,it,vi } from 'vitest';
import { SocialSignIn } from '../auth/social-sign-in';
import SocialSignInScreen from './SocialSignInScreen';
vi.mock('react-native',()=>({Button:'Button',Text:'Text',View:'View'}));
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let screen:ReactTestRenderer;
afterEach(async()=>{if(screen)await act(async()=>screen.unmount());});
function button(title:string){return screen.root.findAll(n=>String(n.type)==='Button'&&n.props.title===title)[0]!;}
it('explains unavailable configuration and disables both providers',async()=>{
 await act(async()=>{screen=create(createElement(SocialSignInScreen,{flow:null,unavailable:'Configure a test project.'}));});
 expect(button('Continue with Google').props.disabled).toBe(true);
 expect(button('Continue with GitHub').props.disabled).toBe(true);
 expect(JSON.stringify(screen.toJSON())).toContain('Configure a test project.');
});
it('disables both buttons during login, shows identity and clears it on sign-out',async()=>{
 let finish!:(r:{type:string;url:string})=>void;
 const flow=new SocialSignIn(()=>({authorize:async()=> 'https://example.test',exchange:async()=>({subject:'person',email:'p@example.com'}),close:async()=>{}}),
  ()=>new Promise(r=>{finish=r;}),'household-shopping-dev://auth/callback');
 await act(async()=>{screen=create(createElement(SocialSignInScreen,{flow}));});
 await act(async()=>{button('Continue with Google').props.onPress();});
 expect(button('Continue with GitHub').props.disabled).toBe(true);
 await act(async()=>finish({type:'success',url:'household-shopping-dev://auth/callback?code=x'}));
 expect(JSON.stringify(screen.toJSON())).toContain('p@example.com');
 await act(async()=>{await button('Sign out').props.onPress();});
 expect(JSON.stringify(screen.toJSON())).not.toContain('p@example.com');
 expect(button('Continue with Google').props.disabled).toBe(false);
});
it('keeps controls locked for two taps before React rerenders',async()=>{
 let finish!:(r:{type:string})=>void;
 const flow=new SocialSignIn(()=>({authorize:async()=> 'https://example.test',exchange:async()=>({subject:'person'}),close:async()=>{}}),()=>new Promise(r=>{finish=r;}),'household-shopping-dev://dev/sign-in');
 await act(async()=>{screen=create(createElement(SocialSignInScreen,{flow}));});
 await act(async()=>{button('Continue with Google').props.onPress();button('Continue with GitHub').props.onPress();});
 expect(button('Continue with Google').props.disabled).toBe(true);
 await act(async()=>finish({type:'cancel'}));
});
it('clears a verified identity when covered by another route while still mounted',async()=>{
 const flow=new SocialSignIn(()=>({authorize:async()=> 'https://example.test',exchange:async()=>({subject:'person',email:'p@example.com'}),close:async()=>{}}),
 async()=>({type:'success',url:'household-shopping-dev://dev/sign-in?code=x'}),'household-shopping-dev://dev/sign-in');
 await act(async()=>{screen=create(createElement(SocialSignInScreen,{flow,active:true}));});
 await act(async()=>{button('Continue with Google').props.onPress();});
 expect(JSON.stringify(screen.toJSON())).toContain('p@example.com');
 await act(async()=>{screen.update(createElement(SocialSignInScreen,{flow,active:false}));});
 await act(async()=>{screen.update(createElement(SocialSignInScreen,{flow,active:true}));});
 expect(JSON.stringify(screen.toJSON())).not.toContain('p@example.com');
});
it('ignores a pending login result after blur and return',async()=>{
 let finish!:(r:{subject:string;email:string})=>void;
 const flow=new SocialSignIn(()=>({authorize:async()=> 'https://example.test',exchange:()=>new Promise(r=>{finish=r;}),close:async()=>{}}),
 async()=>({type:'success',url:'household-shopping-dev://dev/sign-in?code=x'}),'household-shopping-dev://dev/sign-in');
 await act(async()=>{screen=create(createElement(SocialSignInScreen,{flow,active:true}));});
 await act(async()=>{button('Continue with Google').props.onPress();});
 await act(async()=>{screen.update(createElement(SocialSignInScreen,{flow,active:false}));});
 await act(async()=>{screen.update(createElement(SocialSignInScreen,{flow,active:true}));});
 await act(async()=>finish({subject:'old',email:'old@example.com'}));
 expect(JSON.stringify(screen.toJSON())).not.toContain('old@example.com');
});
