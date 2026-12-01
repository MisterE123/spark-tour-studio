import type {SogLodTree} from './lod';

type Change = {leaf:number; from:number; to:number};
export type StationaryExchange = {target:Change; donors:Change[]};
type Focus = {band(leaf:number):number; protectedFromDonation(leaf:number):boolean; distance(leaf:number):number};
type Availability = (leaf:number,level:number) => 'resident'|'loadable'|undefined;

// When regular stereo frames already miss their deadline, permit only a
// paid-for replacement. Every donor keeps a resident representation.
export function planStationaryExchange(tree:SogLodTree, shown:Int8Array, focus:Focus,
    levels:{min:number;max:number}, available:Availability):StationaryExchange|undefined {
  const donors:{change:Change;saving:number}[] = [];
  const cap = 16384;
  for (let leaf=0;leaf<shown.length;leaf++) {
    const from=shown[leaf];
    if (from<0 || from>=levels.max || focus.protectedFromDonation(leaf)) continue;
    const base=leaf*tree.levels, old=tree.count[base+from];
    let to=from, saving=0;
    for(let level=Math.max(from+1,levels.min);level<=levels.max;level++){
      const reduction=old-tree.count[base+level];
      if(reduction>saving && reduction<=cap && available(leaf,level)==='resident'){to=level;saving=reduction;}
    }
    if(saving)donors.push({change:{leaf,from,to},saving});
  }
  donors.sort((a,b)=>b.saving-a.saving);
  // Two bounded greedy passes avoid an expensive knapsack search. A single
  // large donor cannot strand an otherwise affordable pair of smaller ones.
  function pack(smallFirst:boolean) {
    let total=0;
    const items:typeof donors=[];
    for(let i=0;i<donors.length&&total<cap;i++){
      const donor=donors[smallFirst?donors.length-1-i:i];
      if(total+donor.saving>cap)continue;
      items.push(donor);total+=donor.saving;
    }
    return {items,total};
  }
  const largest=pack(false),smallest=largest.total===cap?largest:pack(true);
  const bank=smallest.total>largest.total?smallest:largest;
  const savings=bank.total;
  let target:Change|undefined, cost=0, bestBand=Infinity, bestDistance=Infinity;
  for(let leaf=0;leaf<shown.length;leaf++){
    const from=shown[leaf],band=focus.band(leaf);
    if(from<=levels.min || band>1 || band>bestBand)continue;
    const distance=focus.distance(leaf);
    if(band===bestBand && distance>=bestDistance)continue;
    const base=leaf*tree.levels;
    for(let to=levels.min;to<from && to<=levels.max;to++){
      const extra=tree.count[base+to]-tree.count[base+from];
      if(extra>savings || !available(leaf,to))continue;
      target={leaf,from,to};cost=extra;bestBand=band;bestDistance=distance;
      break;
    }
  }
  if(!target)return;
  // First use the largest available savings to bound how many outer regions
  // change; choose the mildest resident downgrade that pays the final balance.
  const payment:Change[]=[];
  for(const {change,saving} of bank.items){
    if(cost<=0)break;
    if(saving>=cost){
      const base=change.leaf*tree.levels;
      for(let to=Math.max(levels.min,change.from+1);to<=change.to;to++){
        if(tree.count[base+change.from]-tree.count[base+to]>=cost && available(change.leaf,to)==='resident'){
          payment.push({...change,to});break;
        }
      }
      break;
    }
    payment.push(change);cost-=saving;
  }
  return {target,donors:payment};
}
