/** Read legacy tours without changing their saved arrays just by opening them.
 * @template {{id?:string}} T
 * @param {{entry?:string,viewpoints:T[]}} scene
 * @returns {T[]}
 */
export function orderedViews(scene){
 const list=scene.viewpoints,index=scene.entry?list.findIndex(v=>v.id===scene.entry):-1;
 return index>0?[list[index],...list.slice(0,index),...list.slice(index+1)]:list;
}

// Before manual ordering was available, a view's array index was its
// creation order. New captures and duplicates are always appended.
/** @template {{creationOrder?:number}} T
 * @param {{viewpoints:T[]}} scene */
export function createdViews(scene){
 const last=Number.MAX_SAFE_INTEGER;
 return scene.viewpoints.slice().sort((a,b)=>(a.creationOrder??last)-(b.creationOrder??last));
}

// The caller must explicitly confirm a drop at zero. Moving a start is done
// by promoting its replacement. Walking starts and link IDs are independent.
export function placeView(scene,id,index){
 const views=orderedViews(scene).slice();
 const from=views.findIndex(v=>v.id===id);
 if(from<0||!Number.isInteger(index)||index<0||index>=views.length||from===0&&index!==0)return;
 createdViews(scene).forEach((view,i)=>{view.creationOrder=i;});
 views.splice(index,0,...views.splice(from,1));
 scene.viewpoints=views;
 scene.entry=views[0].id;
}

export function viewDropIndex(from,row,after){
 // The full pinned row is a drop target. The dialog offers second place too.
 if(row===0)return 0;
 const slot=row+(after?1:0);
 return from<slot?slot-1:slot;
}
