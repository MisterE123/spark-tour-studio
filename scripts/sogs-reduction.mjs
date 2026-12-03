// The pinned adaptive implementation can merge one block on CPU, but explicitly
// requires WebGPU for multiple blocks. Discover that real capability boundary;
// a point-count guess would be wrong when the memory budget changes block size.
export const cpuAdaptiveUnavailable=error=>/^multi-block adaptive decimation requires (?:WebGPU \(|a WebGPU block working set that fits the adapter limits)/.test(error?.message||'');

// One merge generation retains ceil(N / 2). Rounding its target down would
// trigger another full planning pass merely to remove one Gaussian from odd N.
export const sogsTargetCount=(count,ratio)=>Math.max(1,Math.ceil(count*ratio));

// Keep the extra overview within the viewer's default L0–L7 range and only
// spend conversion time when it cuts at least a quarter of the coarse count.
const headsetOverviewCounts=[210_000,90_000];
export function planHeadsetOverview(reducedCounts){
 const previousCount=reducedCounts.at(-1);
 const available=7-reducedCounts.length;
 if(available<=0)return {status:'skipped',reason:'level-limit',previousCount};
 // Taking the coarsest targets first when space is limited still leaves the
 // most affordable overview. The eligible targets are emitted fine to coarse.
 const counts=headsetOverviewCounts.filter(count=>count*4<=previousCount*3).slice(-available);
 if(!counts.length)return {status:'skipped',reason:'already-coarse',previousCount};
 return {status:'added',counts,previousCount};
}

export async function reduceSogsLevel({method,open,adaptive,uniform,pool,options,device,progress=()=>{}}){
 let input=await open(),effective=method,fallback='';
 const reduce=()=>device.run(()=> (effective==='adaptive'?adaptive:uniform)(input,pool,options));
 try{return {source:await reduce(),method:effective,fallback};}
 catch(error){
  if(device.backend!=='cpu'||effective!=='adaptive'||!cpuAdaptiveUnavailable(error))throw error;
  fallback=error.message;effective='uniform';await Promise.resolve(input.close()).catch(()=>{});
  progress('Adaptive multi-block reduction needs WebGPU; continuing with uniform CPU reduction.');
  input=await open();return {source:await reduce(),method:effective,fallback};
 }
}

// Adaptive decimation halves the count each generation (next = n - floor(n/2)) until
// the target is reached, so deeper levels pass through exactly the counts that the
// shallower levels end on. These helpers plan how to build all detail levels from one
// walk instead of restarting every level from the original splats.
export function halvingChain(count,stop){const chain=[];let n=count;while(n>1){const next=n-Math.floor(n/2);if(next<=stop)break;chain.push(next);n=next;}return chain;}
export function planLevelReuse(count,targets){
 if(targets.length<2||targets.some((t,i)=>!(t>=1&&t<count)||(i&&t>=targets[i-1])))return null;
 const deepest=targets.at(-1),chain=halvingChain(count,deepest),plan=new Map();
 for(const target of targets.slice(0,-1)){
  const exact=chain.indexOf(target);
  if(exact>=0){plan.set(target,{via:'generation',generation:exact+1});continue;}
  let ancestor=-1;for(let i=0;i<chain.length;i++)if(chain[i]>target)ancestor=i;
  plan.set(target,ancestor>=0?{via:'ancestor',generation:ancestor+1}:{via:'source'});
 }
 return {deepest,chain,plan};
}
