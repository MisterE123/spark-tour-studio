// What a published website says about itself (config/site-publication.json), and whether a web address shows it.
// Called only for an address Studio itself set up: GitHub's web page address for the recorded account, or the
// recorded Cloudflare address. Any other host is refused before any request is made.
const https=require('node:https'),crypto=require('node:crypto');
const marker='config/site-publication.json',defaultLimit=16*1024*1024,defaultTimeout=10000;
const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
function stable(value){if(Array.isArray(value))return '['+value.map(stable).join(',')+']';if(isObject(value))return '{'+Object.keys(value).filter(key=>value[key]!==undefined).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}';return JSON.stringify(value)??'null';}
const idPattern=/^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/;

// The identity fields of a version file. Missing fields are empty strings: a file written before these
// fields existed (or by an older Studio) has no siteId.
function parseIdentity(value){
 if(!isObject(value)||value.format!=='spark-tour-site'||value.version!==1)return null;
 const text=(item,max)=>typeof item==='string'?item.slice(0,max):'';
 const fingerprint=isObject(value.source)&&typeof value.source.fingerprint==='string'&&/^[A-Za-z0-9:_-]{1,200}$/.test(value.source.fingerprint)?value.source.fingerprint:'';
 const time=Date.parse(value.publishedAt);
 return {siteId:typeof value.siteId==='string'&&idPattern.test(value.siteId)?value.siteId:'',revision:typeof value.revision==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value.revision)?value.revision:'',publishedAt:Number.isFinite(time)?new Date(time).toISOString():'',title:text(value.title,300),fingerprint};
}

// The fields a publish adds to the version file. The previous file is reused for `revision` and `publishedAt`
// when nothing else changed, so publishing again with no change makes no new version.
function versionFields({previous,fresh,siteId='',title,fingerprint,now=()=>new Date(),newRevision=()=>crypto.randomUUID(),newId=()=>crypto.randomUUID()}){
 // The ID the project's record holds wins; else the one the folder already carries (it identifies itself); else a new one.
 let carried='';try{const old=typeof previous==='string'?JSON.parse(previous):previous;if(isObject(old)&&typeof old.siteId==='string'&&idPattern.test(old.siteId))carried=old.siteId;}catch{}
 siteId=siteId||carried||newId();
 const next={siteId,revision:'',publishedAt:'',title:String(title??'').slice(0,300),fingerprint};
 const strip=value=>{const copy={...value};delete copy.revision;delete copy.publishedAt;return stable(copy);};
 let same=false;
 try{const old=typeof previous==='string'?JSON.parse(previous):previous;if(isObject(old)&&typeof old.revision==='string'&&typeof old.publishedAt==='string'){const {revision,publishedAt,...rest}=old;same=strip(rest)===strip({...fresh,siteId,title:next.title,source:{...(fresh.source||{}),fingerprint}});if(same){next.revision=revision;next.publishedAt=publishedAt;}}}catch{}
 if(!same){next.revision=newRevision();next.publishedAt=now().toISOString();}
 next.reusedRevision=same;
 return next;
}

// The host a request may go to, or '' when the address is not one Studio set up.
function allowedHost(address,{account='',cloudflareAddress=''}={}){
 let url;try{url=new URL(address);}catch{return null;}
 if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
 const host=url.hostname.toLowerCase();
 if(account&&/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(account)&&host===account.toLowerCase()+'.github.io')return url;
 if(cloudflareAddress){try{const known=new URL(cloudflareAddress);if(known.protocol==='https:'&&!known.username&&!known.password&&known.hostname.toLowerCase()===host)return url;}catch{}}
 return null;
}

// Default transport: HTTPS GET, no credentials, no cookies, no redirects followed, no agent reuse.
function httpsTransport(url,{signal,headers}){
 return new Promise((ok,fail)=>{
  const request=https.get(url,{headers,agent:false,signal},response=>ok({status:response.statusCode,headers:response.headers,body:response}));
  request.on('error',fail);
 });
}
async function readBody(body,limit){
 const chunks=[];let size=0;
 for await(const chunk of body){size+=chunk.length;if(size>limit){body.destroy?.();return null;}chunks.push(chunk);}
 return Buffer.concat(chunks).toString('utf8');
}

// Answers {shows, reason, identity}. `expected` is {siteId, revision}. Never throws.
// reason: shows-it | host-refused | unreachable | timeout | status | redirect | too-large | not-json | not-a-tour | no-id | other-tour | other-version
async function readSiteVersion(address,expected,options={}){
 const {account,cloudflareAddress,timeoutMs=defaultTimeout,maxBytes=defaultLimit,transport=httpsTransport}=options;
 const base=allowedHost(address,{account,cloudflareAddress});
 if(!base)return {shows:false,reason:'host-refused'};
 const url=new URL(base.href);url.search='';url.hash='';url.pathname=url.pathname.replace(/[^/]*$/,'')+marker;
 const controller=new AbortController();let timedOut=false;
 const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
 try{
  const response=await transport(url.href,{signal:controller.signal,headers:{accept:'application/json','user-agent':'Spark-Tour-Studio'}});
  if(response.status>=300&&response.status<400){response.body?.destroy?.();return {shows:false,reason:'redirect'};}
  if(response.status!==200){response.body?.destroy?.();return {shows:false,reason:'status'};}
  const length=Number(response.headers?.['content-length']);if(Number.isFinite(length)&&length>maxBytes){response.body?.destroy?.();return {shows:false,reason:'too-large'};}
  const text=await readBody(response.body,maxBytes);if(text===null)return {shows:false,reason:'too-large'};
  let value;try{value=JSON.parse(text);}catch{return {shows:false,reason:'not-json'};}
  const identity=parseIdentity(value);if(!identity)return {shows:false,reason:'not-a-tour'};
  if(!identity.siteId)return {shows:false,reason:'no-id',identity};
  if(!expected?.siteId||identity.siteId!==expected.siteId)return {shows:false,reason:'other-tour',identity};
  if(!expected.revision||identity.revision!==expected.revision)return {shows:false,reason:'other-version',identity};
  return {shows:true,reason:'shows-it',identity};
 }catch{return {shows:false,reason:timedOut?'timeout':'unreachable'};}
 finally{clearTimeout(timer);}
}
module.exports={marker,parseIdentity,versionFields,allowedHost,readSiteVersion,httpsTransport};
