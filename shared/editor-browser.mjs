// Sorting never changes the authored order. Older tours use their existing array order.
const names=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
export function browserItems(items,{query='',sort='name',descending=false,type='all',kind=item=>item.kind,label=item=>item.label||item.name||'',distance=(_item)=>Number(0)}={}){
 const text=query.trim().toLocaleLowerCase();
 return items.map((item,index)=>({item,index,label:label(item),distance:distance(item)}))
  .filter(row=>(type==='all'||kind(row.item)===type)&&(!text||row.label.toLocaleLowerCase().includes(text)))
  .sort((a,b)=>{let result=sort==='order'?a.index-b.index:sort==='distance'?a.distance-b.distance:sort==='created'?(a.item.createdAt??(-1e12+a.index))-(b.item.createdAt??(-1e12+b.index)):names.compare(a.label,b.label);if(!Number.isFinite(result))result=0;return (descending?-result:result)||a.index-b.index;});
}
export function editorLayout(value={},width=1280){
 const maxLeft=Math.max(180,Math.min(440,width-480));
 const left=Math.min(maxLeft,Math.max(180,Number(value.left)||235));
 const maxRight=Math.max(240,Math.min(580,width-left-320));
 return {left,right:Math.min(maxRight,Math.max(240,Number(value.right)||340)),browser:value.browser!==false,inspector:value.inspector!==false};
}

// Bounds exclude the row being dragged, so the slot is the final array index.
// A centered drop moves past the target in the direction of travel. A pinned
// first row is one large target because its dialog also offers second place.
export function rowInsertionIndex(others,y,from,pinned=false){
 for(const [i,{top,height}] of others.entries()){
  if(pinned&&i===0){
   if(y<=top+height)return 0;
  }else{
   const middle=top+height/2;
   if(i<from?y<=Math.ceil(middle):y<Math.floor(middle))return i;
  }
 }
 return others.length;
}
