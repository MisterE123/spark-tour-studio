// Session-local log, independent of renderer and IPC. Keep the first and
// latest sample of a consecutive monotonic progress counter.
export function createStatusLog(limit=2500,now=Date.now){
 const entries=[],listeners=new Set();
 let revision=0,omitted=0;
 const notify=()=>{revision++;for(const listener of listeners)listener();};
 const counter=text=>{const match=/^(.*?[^\s])\s+(\d[\d,]*)\s*\/\s*(\d[\d,]*)(\s*%?)$/.exec(text);
  if(!match)return null;const value=Number(match[2].replaceAll(',','')),total=Number(match[3].replaceAll(',',''));
  if(!Number.isSafeInteger(value)||!Number.isSafeInteger(total)||value>total)return null;
  return {key:match[1]+'\0'+total+match[4].trim(),value};
 };
 const append=(text)=>{
  if(typeof text!=='string'||!text.trim())return;
  const at=new Date(now()).toISOString(),last=entries.at(-1),sample=counter(text);
  if(last?.text===text){last.count++;notify();return;}
  if(last?.sample&&sample&&sample.key===last.sample.key&&sample.value>last.sample.value){
   if(!last.final)last.firstCount=last.count;
   last.final={text,at};last.sample=sample;last.text=text;last.count=1;
  }else {
   entries.push({text,at,count:1,sample,final:null,first:text,firstCount:1});
   if(entries.length>limit){entries.shift();omitted++;}
  }
  notify();
 };
 const format=(at,text,count)=>`[${at}] ${text}${count>1?` (×${count})`:''}`;
 const read=()=>[...(omitted?[`[${omitted} earlier log ${omitted===1?'entry':'entries'} omitted]`]:[]),...entries.flatMap(e=>e.final?
  [format(e.at,e.first,e.firstCount),format(e.final.at,e.final.text,e.count)]:
  [format(e.at,e.text,e.count)])].join('\n');
 return {append,read,version:()=>revision,subscribe(listener){listeners.add(listener);return()=>{listeners.delete(listener);};}};
}
