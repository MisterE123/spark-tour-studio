// Checks a scene address before Studio adds it as a hosted scene (#27).
// Each failure names the one thing that is wrong, in the order a person
// would fix them: the address, HTTPS, the server answering, the server
// letting Studio read it (CORS), and the file being one the viewer renders.
import {isRadReference,isSogsReference,splatFormat} from './splat-format.mjs';
import {inspectSogLod,inspectSogMeta} from './sog-metadata.mjs';

export const HOSTED_SCENE_ACCEPTS='A .sog file, or a SOGS meta.json or lod-meta.json, over HTTPS.';
const LOOPBACK=new Set(['localhost','127.0.0.1','[::1]']);
const ZIP=[0x50,0x4b,0x03,0x04];

// http://localhost, 127.0.0.1 and [::1] count as secure, as they do for the
// browser's own secure-context rule, so a scene served on this computer can be
// tried without a certificate. Anything else must be HTTPS: a published tour
// is served over HTTPS and cannot load a plain-HTTP scene.
export const isLoopbackHost=host=>LOOPBACK.has(String(host).toLowerCase());

export function parseHostedSceneAddress(input){
 const text=typeof input==='string'?input.trim():'';
 if(!text)return {ok:false,step:'address',message:'Enter the scene\u2019s web address.'};
 let url;
 try{url=new URL(text);}catch{return {ok:false,step:'address',message:'That is not a complete web address. It should look like https://example.com/scenes/hall/lod-meta.json.'};}
 if(url.protocol==='http:'&&!isLoopbackHost(url.hostname))return {ok:false,step:'https',message:'The address must start with https://. Published tours load over HTTPS and cannot load a scene from a plain http:// address.'};
 if(!['http:','https:'].includes(url.protocol))return {ok:false,step:'https',message:`Studio can only load a scene from an https:// address, not ${url.protocol}.`};
 if(url.username||url.password)return {ok:false,step:'address',message:'Remove the user name and password from the address. A hosted scene must be readable without signing in.'};
 if(isRadReference(url.href))return {ok:false,step:'format',message:'RAD scenes are no longer shown by the viewer. Use a .sog file or a SOGS lod-meta.json.'};
 if(!isSogsReference(url.href))return {ok:false,step:'format',message:'The address must end in .sog, meta.json or lod-meta.json.'};
 return {ok:true,url:url.href,format:splatFormat(url.href)};
}

const timed=(ms,signal)=>{const controller=new AbortController();const timer=setTimeout(()=>controller.abort(new Error('timeout')),ms);signal?.addEventListener('abort',()=>controller.abort(signal.reason),{once:true});return {signal:controller.signal,done:()=>clearTimeout(timer)};};
const statusText=status=>({401:'it needs a sign-in',403:'access is refused',404:'there is no file at that address',410:'the file was removed'})[status]||'it did not send the file';

// Fetch one address with CORS. When that fails, a no-cors request tells
// "nothing answered" apart from "answered, but would not let Studio read it".
async function reach(fetcher,href,{timeoutMs,signal,label}){
 const host=new URL(href).host,time=timed(timeoutMs,signal);
 try{
  const response=await fetcher(href,{mode:'cors',credentials:'omit',cache:'no-store',signal:time.signal});
  if(!response.ok)return {ok:false,step:'answer',message:`${label} answered ${response.status}${response.statusText?' '+response.statusText:''}: ${statusText(response.status)}.`};
  return {ok:true,response,time};
 }catch(error){
  time.done();
  if(signal?.aborted)return {ok:false,step:'cancelled',message:'Check cancelled.'};
  if(time.signal.aborted)return {ok:false,step:'answer',message:`${host} did not answer within ${Math.round(timeoutMs/1000)} seconds.`};
  const probe=timed(timeoutMs,signal);
  try{await fetcher(href,{mode:'no-cors',credentials:'omit',cache:'no-store',signal:probe.signal});}
  catch{return {ok:false,step:'answer',message:`${host} does not answer. Check the address and your connection.`};}
  finally{probe.done();}
  return {ok:false,step:'cors',message:`${host} answered but does not let Studio read ${label==='The address'?'the scene':label.toLowerCase()} (no CORS permission). The server must send Access-Control-Allow-Origin for this scene${typeof location==='object'&&location?.origin?` (Studio\u2019s origin is ${location.origin})`:''}.`};
 }
}

async function firstBytes(response,count){
 const reader=response.body?.getReader?.();
 if(!reader)return new Uint8Array(await response.arrayBuffer()).subarray(0,count);
 const parts=[];let length=0;
 try{while(length<count){const {done,value}=await reader.read();if(done)break;parts.push(value);length+=value.length;}}
 finally{reader.cancel().catch(()=>{});}
 const out=new Uint8Array(Math.min(length,count));let at=0;for(const part of parts){out.set(part.subarray(0,out.length-at),at);at+=part.length;if(at>=out.length)break;}
 return out;
}

export async function checkHostedScene(input,{fetch:fetcher=globalThis.fetch,timeoutMs=15000,signal}={}){
 const parsed=parseHostedSceneAddress(input);
 if(!parsed.ok)return parsed;
 const {url,format}=parsed;
 const main=await reach(fetcher,url,{timeoutMs,signal,label:'The address'});
 if(!main.ok)return main;
 let companion;
 try{
  if(url.toLowerCase().split(/[?#]/)[0].endsWith('.sog')){
   const head=await firstBytes(main.response,4);
   if(head.length<4||ZIP.some((byte,i)=>head[i]!==byte))return {ok:false,step:'format',message:'The file at that address is not a .sog archive.'};
  }else{
   let meta;
   try{meta=JSON.parse(await main.response.text());}catch{return {ok:false,step:'format',message:'The file at that address is not JSON, so it is not a SOGS meta.json or lod-meta.json.'};}
   try{
    if(format==='sog-lod'){inspectSogLod(meta);companion=meta.filenames[0];}
    else companion=inspectSogMeta(meta).files[0];
   }catch(error){return {ok:false,step:'format',message:`The file at that address is not a scene the viewer can show: ${error?.message||error}`};}
  }
 }finally{main.time.done();}
 if(companion){
  let next;try{next=new URL(companion,url).href;}catch{return {ok:false,step:'format',message:`The scene lists a file Studio cannot address: ${companion}.`};}
  const part=await reach(fetcher,next,{timeoutMs,signal,label:`Its file ${companion}`});
  if(!part.ok)return {...part,message:`The scene\u2019s index loads, but ${part.message.charAt(0).toLowerCase()+part.message.slice(1)}`};
  part.time.done();part.response.body?.cancel?.().catch(()=>{});
 }
 const loopback=url.startsWith('http:');
 return {ok:true,url,format,...loopback?{note:'This address is on this computer only; visitors will not be able to load it.'}:{}};
}