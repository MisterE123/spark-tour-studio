'use strict';
/* Assets and scenes mockup (issue #42). Plain DOM; one render() redraws the editor from `S`.
   Wording comes from README section 8 (IDs in comments). Every name is invented. */
const I=/*ICONS*/{};
const frame=document.getElementById('frame');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(n,s=20)=>`<svg class="material-icon" width="${s}" height="${s}" viewBox="0 -960 960 960" aria-hidden="true" focusable="false"><path d="${I[n]}"/></svg>`;
const MB=1024*1024;
const fmt=b=>b==null?'':b<MB?Math.max(1,Math.round(b/1024))+' KB':b<1024*MB?(b/MB).toFixed(1).replace(/\.0$/,'')+' MB':(b/1024/MB).toFixed(1).replace(/\.0$/,'')+' GB';

/* ---------- pictures, drawn ---------- */
function paint(w,h,fn){const c=document.createElement('canvas');c.width=w;c.height=h;fn(c.getContext('2d'),w,h);return c.toDataURL('image/png');}
function rnd(seed){let s=seed>>>0||1;return()=>(s=(s*1664525+1013904223)>>>0)/4294967296;}
function harbour(ctx,w,h,p){
 const g=ctx.createLinearGradient(0,0,0,h);g.addColorStop(0,p[0]);g.addColorStop(.55,p[1]);g.addColorStop(.56,p[2]);g.addColorStop(1,p[3]);ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
 const r=rnd(p[4]);ctx.filter=`blur(${Math.max(1,w/260)}px)`;
 for(let i=0;i<Math.round(w/14);i++){const x=r()*w,bw=w*(.04+r()*.09),bh=h*(.08+r()*.22);ctx.fillStyle=`rgba(${20+r()*40},${25+r()*40},${35+r()*40},.9)`;ctx.fillRect(x,h*.55-bh,bw,bh);if(r()>.5){ctx.fillStyle=`rgba(255,${190+r()*50},120,${.5+r()*.4})`;ctx.fillRect(x+bw*.3,h*.55-bh*.6,bw*.12,bh*.12);}}
 if(p[5]){ctx.fillStyle='#d9d4c8';ctx.fillRect(w*.72,h*.18,w*.035,h*.37);ctx.fillStyle='#fff3b0';ctx.beginPath();ctx.arc(w*.737,h*.17,w*.02,0,7);ctx.fill();}
 for(let i=0;i<w/3;i++){ctx.fillStyle=`rgba(255,${200+r()*55},${150+r()*80},${r()*.25})`;const x=r()*w,y=h*.56+r()*h*.44;ctx.fillRect(x,y,w*.03*r(),1.5);}
 ctx.filter='none';
}
const palettes=[['#1c2a44','#c07a52','#2b3a4a','#0d161e',3,0],['#2a3138','#8c8f86','#39434b','#11181d',7,0],['#101a30','#4b5f86','#1d2a3c','#090f18',11,1],['#3a2f2a','#a2876a','#4a3d33','#17110e',13,0],['#22303a','#6f8794','#2f3e48','#0e151b',17,0],['#2c3a4c','#d7a46c','#3a4a5a','#121a22',19,1],['#1e2630','#57677a','#2a3440','#0c1116',23,0],['#2d2438','#b06a7a','#3b2f45','#120d18',29,1]];
const pics={};
function scenePic(i){const k='s'+i;return pics[k]||(pics[k]=paint(96,66,(c,w,h)=>harbour(c,w,h,palettes[i%palettes.length])));}
const imageArt={
 dawn:(c,w,h)=>harbour(c,w,h,['#f1b38a','#f7d7a8','#6b7f91','#2d3a46',5,1]),
 hands:(c,w,h)=>{c.fillStyle='#5b4636';c.fillRect(0,0,w,h);c.filter='blur(2px)';c.fillStyle='#c89a78';c.beginPath();c.ellipse(w*.35,h*.55,w*.2,h*.22,.4,0,7);c.fill();c.beginPath();c.ellipse(w*.66,h*.5,w*.18,h*.2,-.3,0,7);c.fill();c.strokeStyle='#e8dcc0';c.lineWidth=1.5;for(let i=0;i<10;i++){c.beginPath();c.moveTo(0,i*h/10);c.lineTo(w,i*h/10+h*.2);c.stroke();}c.filter='none';},
 tide:(c,w,h)=>{c.fillStyle='#e9e1cc';c.fillRect(0,0,w,h);c.strokeStyle='#8a7d64';for(let i=1;i<8;i++){c.beginPath();c.moveTo(0,i*h/8);c.lineTo(w,i*h/8);c.stroke();}c.fillStyle='#4a4232';c.fillRect(w*.1,h*.08,w*.5,h*.06);},
 logo:(c,w,h)=>{c.fillStyle='#0f3b52';c.fillRect(0,0,w,h);c.strokeStyle='#e8f3f6';c.lineWidth=h*.06;c.beginPath();c.arc(w/2,h/2,h*.32,0,7);c.stroke();c.beginPath();c.moveTo(w/2-h*.25,h*.56);c.quadraticCurveTo(w/2-h*.1,h*.44,w/2,h*.56);c.quadraticCurveTo(w/2+h*.1,h*.68,w/2+h*.25,h*.56);c.stroke();},
 sketch:(c,w,h)=>{c.fillStyle='#efe9dc';c.fillRect(0,0,w,h);c.strokeStyle='#5d564a';c.lineWidth=1;const r=rnd(9);for(let i=0;i<40;i++){c.beginPath();const x=r()*w,y=h*.4+r()*h*.4;c.moveTo(x,y);c.lineTo(x+r()*30-15,y-r()*20);c.stroke();}},
 sky:(c,w,h)=>{const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,'#1b2350');g.addColorStop(.6,'#c4687a');g.addColorStop(1,'#f3b46e');c.fillStyle=g;c.fillRect(0,0,w,h);c.filter='blur(3px)';c.fillStyle='#ffffff40';for(let i=0;i<6;i++){c.beginPath();c.ellipse(w*(.1+i*.17),h*(.3+(i%2)*.1),w*.1,h*.05,0,0,7);c.fill();}c.filter='none';},
 loft:(c,w,h)=>harbour(c,w,h,['#3b3128','#8a6f52','#43372c','#1a140f',31,0]),
};
function art(name){return pics['a:'+name]||(pics['a:'+name]=paint(160,110,imageArt[name]||imageArt.sketch));}

/* ---------- the tour ---------- */
const GROUPS=[['objects','Objects','view_in_ar','Object'],['images','Images','image','Image'],['sounds','Sounds','volume_up','Sound'],['videos','Videos','video','Video'],['docs','Pages and documents','doc','Document'],['bgsplats','Background splats','panorama','Background splat'],['old','Old scene files','image_arrow_up','Scene files']];
const G=Object.fromEntries(GROUPS.map(([id,label,ic,kind])=>[id,{id,label,icon:ic,kind}]));
const ARTICLE={objects:'an object',images:'an image',sounds:'a sound',videos:'a video',docs:'a document',bgsplats:'a background splat'};

function baseTour(){
 const scenes=[
  {id:'s1',name:'Harbour Gate',views:['Arrival','The gate arch','Quay steps','Bollards','Toll house','Gate tower','Harbour view','Net store','Lamp post'],bubbles:[
   {id:'b1',label:'Welcome to the harbour',type:'info',place:'image'},{id:'b2',label:'Light from the sea',type:'object'},{id:'b3',label:'To the fish market',type:'scene',target:'s2'}],
   file:{name:'harbour-gate.sog',kind:'Single-file SOG',size:286*MB,where:'In the project folder'},pal:0,bg:'panorama'},
  {id:'s2',name:'Fish Market Hall',views:['Hall entrance','Auction floor','Ice house door','Gallery','Scales','Weighing room','Back door'],bubbles:[
   {id:'b4',label:'The menders',type:'info',place:'image'},{id:'b5',label:'Ice house',type:'info',place:'image'}],
   file:{name:'fish-market (folder)',kind:'Streamed SOG',size:1.4*1024*MB,where:'Linked from D:\\Scans\\Fish market'},pal:1},
  {id:'s3',name:'Lighthouse Gallery',views:['Spiral stair','Lamp room','Gallery rail','Keeper\u2019s desk','North window'],bubbles:[
   {id:'b6',label:'The lens',type:'object'},{id:'b7',label:'Keeper\u2019s log',type:'info',place:'image'}],
   file:{name:'lighthouse-gallery.sog',kind:'Single-file SOG',size:412*MB,where:'In the project folder'},pal:2,bg:'panorama'},
  {id:'s4',name:'Ropewalk Workshop',views:['Workshop door','The long walk','Spinning wheel','Tar store','Rope coils','Loft'],bubbles:[
   {id:'b8',label:'Prices',type:'info',place:'link'},{id:'b9',label:'Annual report',type:'info',place:'link'},{id:'b15',label:'To the gate',type:'scene',target:'s1'}],
   file:{name:'ropewalk.sog',kind:'Single-file SOG',size:198*MB,where:'In the project folder'},pal:3},
  {id:'s5',name:'Customs House Steps',views:['Lower steps','Upper landing','Tide gauge','Porch'],bubbles:[
   {id:'b10',label:'Tide tables',type:'info',place:'image'}],
   file:{name:'customs-house (folder)',kind:'Streamed SOG',size:null,where:'Linked from E:\\Scans 2024\\Customs house'},pal:4,missing:true},
  {id:'s6',name:'Dry Dock at Low Tide',views:['Dock gate','Keel blocks','Pump house','Capstan','Slipway','Dock floor','Caisson','Crane'],bubbles:[
   {id:'b11',label:'The bell',type:'object'},{id:'b12',label:'Launch day',type:'info',place:'video'},{id:'b16',label:'Back to the gate',type:'scene',target:'s1'}],
   file:{name:'dry-dock.sog',kind:'Single-file SOG',size:534*MB,where:'In the project folder'},pal:5,bg:'splat'},
  {id:'s7',name:'Harbour Master\u2019s Office',views:['Doorway','Chart table','Window seat','Clock','Strongbox'],bubbles:[
   {id:'b13',label:'Telescope',type:'object'},{id:'b14',label:'Lens on loan',type:'object'}],
   file:{name:'harbour-master.sog',kind:'Single-file SOG',size:244*MB,where:'In the project folder'},pal:6,replacing:62},
 ];
 const A=(id,group,name,ext,size,where,uses,more={})=>({id,group,name,ext,size,where,uses,...more});
 const assets=[
  A('a1','objects','Lighthouse lens','sog',38.4*MB,'Linked from D:\\Scans\\Objects',['bubble:s3:b6','bubble:s1:b2','bubble:s7:b14'],{file:'lighthouse-lens.sog'}),
  A('a2','objects','Ship\u2019s bell','sog',12.1*MB,'In the project folder',['bubble:s6:b11'],{file:'ships-bell.sog'}),
  A('a3','objects','Brass telescope','sog',148*MB,'In the project folder',['bubble:s7:b13'],{file:'brass-telescope.sog'}),
  A('a4','objects','Anchor (old scan)','sog',22*MB,'Linked from D:\\Scans\\Objects',[],{file:'anchor-old.sog'}),
  A('a5','images','Harbour at dawn','jpg',2.4*MB,'In the project folder',['cover','share'],{art:'dawn'}),
  A('a6','images','Net menders\u2019 hands','jpg',1.1*MB,'In the project folder',['bubble:s2:b4'],{art:'hands'}),
  A('a7','images','Tide table, 1902','png',3.8*MB,'Linked from D:\\Archive\\Tide tables',['bubble:s5:b10'],{art:'tide',missing:true}),
  A('a8','images','Harbour Trust logo','svg',18*1024,'In the project folder',['logo','favicon'],{art:'logo'}),
  A('a9','images','Old quay sketch','jpg',.9*MB,'In the project folder',[],{art:'sketch'}),
  A('a15','images','Evening sky panorama','jpg',6.3*MB,'In the project folder',['bg:s3','bg:s1'],{art:'sky'}),
  A('a10','sounds','Gulls and rigging','mp3',4.2*MB,'Linked from D:\\Sound\\Harbour',['sound:s1','sound:s6']),
  A('a11','sounds','Rope maker\u2019s story','mp3',9.8*MB,'Linked from D:\\Sound\\Interviews',['viewsound:s4:The long walk']),
  A('a12','videos','Launching the lifeboat, 1958','mp4',64*MB,'Linked from D:\\Film',['bubble:s6:b12']),
  A('a13','docs','Ropewalk price list','pdf',.6*MB,'In the project folder',['bubble:s4:b8']),
  A('a14','docs','Harbour Trust annual report 1911, pages 14 to 22, scanned at the county archive','pdf',7.2*MB,'In the project folder',['bubble:s4:b9']),
  A('a16','bgsplats','Low cloud over the bay','sog',96*MB,'Linked from D:\\Scans\\Sky',['bg:s6']),
  A('a17','old','Customs House, first scan','',1.2*1024*MB,'In the project folder',[]),
  A('a18','old','harbour-gate-draft','sog',310*MB,'In the project folder',[],{undoKeep:true}),
 ];
 return {scenes,assets,startId:'s1',title:'Harbour Heritage Walk'};
}

/* ---------- state ---------- */
let S, T, undoStack=[], redoStack=[];
function fresh(){T=baseTour();undoStack=[];redoStack=[];S={tab:'scenes',insp:'scene',sceneId:'s3',bubbleId:'',viewName:'',assetId:'',filter:'all',query:'',collapsed:{},renaming:null,menu:null,dialog:null,chooser:null,drag:null,frozenDrag:null,status:'Lighthouse Gallery: scene ready.',focusKey:'',flash:'',settings:false};}
const snap=()=>JSON.stringify(T);
function change(fn){undoStack.push(snap());if(undoStack.length>100)undoStack.shift();redoStack=[];fn();}
function doHistory(dir){const from=dir==='undo'?undoStack:redoStack,to=dir==='undo'?redoStack:undoStack;if(!from.length)return;to.push(snap());T=JSON.parse(from.pop());S.status=dir==='undo'?'Undone.':'Redone.';S.menu=null;S.chooser=null;S.renaming=null;render();}
const sceneById=id=>T.scenes.find(s=>s.id===id);
const assetById=id=>T.assets.find(a=>a.id===id);
const assetFor=key=>T.assets.find(a=>a.uses.includes(key));
const dest=()=>document.getElementById('c-dest').value;
function assetState(a){if(a.missing)return 'missing';if(!a.uses.length)return 'unused';if(dest()==='github'&&a.size>100*MB&&a.group!=='old')return 'large';return '';}
const pill=st=>st==='missing'?'<span class="pill missing">Missing</span>':st==='unused'?'<span class="pill unused">Not used</span>':st==='large'?'<span class="pill large">Too large for GitHub</span>':'';
function announce(t){const l=frame.querySelector('#mk-live');if(l){l.textContent='';setTimeout(()=>{l.textContent=t;},30);}}

/* ---------- places (where an asset is used) ---------- */
function place(key){
 const [k,sid,x]=key.split(':'),s=sceneById(sid);
 if(k==='bubble'){const b=s?.bubbles.find(b=>b.id===x);return {key,kind:'bubble',role:b?.type==='object'?'object':b?.place,scene:s,bubble:b,text:`${s?.name} \u203a Bubble \u201c${b?.label}\u201d`,icon:b?.type==='object'?'view_in_ar':'chat_info'};}
 if(k==='sound')return {key,kind:'sound',role:'sound',scene:s,text:`${s?.name} \u203a Scene sound`,icon:'volume_up'};
 if(k==='viewsound')return {key,kind:'viewsound',role:'sound',scene:s,view:x,text:`${s?.name} \u203a View \u201c${x}\u201d \u203a Sound`,icon:'photo'};
 if(k==='bg')return {key,kind:'bg',role:'background',scene:s,text:`${s?.name} \u203a Background`,icon:'panorama'};
 if(k==='pic')return {key,kind:'pic',role:'picture',scene:s,text:`${s?.name} \u203a Scene picture`,icon:'image'};
 const tour={cover:'Tour settings \u203a Cover image',share:'Branding \u203a Share image',logo:'Branding \u203a Logo',favicon:'Branding \u203a Browser icon'};
 return {key,kind:'tour',role:key,text:tour[key],icon:'settings'};
}
function removeLine(p){ // R4–R12
 const r=p.role;
 if(r==='object')return 'the bubble keeps its story, with no object to turn.';
 if(r==='image')return 'the image block is left empty.';
 if(r==='video'||r==='link')return 'the link is removed; its text stays.';
 if(r==='sound')return 'no sound plays.';
 if(r==='background')return 'the background becomes the plain colour.';
 if(r==='cover')return 'Studio uses the start scene\u2019s picture instead.';
 if(r==='picture')return 'the scene uses its starting view\u2019s picture.';
 if(r==='share')return 'not shown; the cover image is used instead.';
 return 'not shown.';
}
const kindOf=a=>G[a.group].kind+(a.group==='images'&&a.art==='sky'?' (360\u00b0 panorama)':'');
function thumb(a,cls='thumb'){if(a.missing)return `<span class="${cls} icon">${icon('error',18)}</span>`;return a.art?`<img class="${cls}" src="${art(a.art)}" alt="">`:`<span class="${cls} icon">${icon(G[a.group].icon,18)}</span>`;}

/* ---------- render ---------- */
function render(){
 const scene=sceneById(S.sceneId);
 frame.innerHTML=`<canvas class="stage-canvas" id="stage"></canvas><div class="studio">${header()}${sidebar()}${workspace(scene)}${inspector(scene)}</div>${S.dialog?dialogHtml():''}${S.settings?settingsHtml():''}${S.menu?menuHtml():''}${S.chooser?chooserHtml():''}`;
 drawStage(scene);
 if(S.frozenDrag)freezeDrag();
 const f=S.focusKey&&frame.querySelector(`[data-focus="${CSS.escape(S.focusKey)}"]`);
 if(f){f.focus({preventScroll:false});if(f.select&&f.classList.contains('rename-input'))f.select();}
 S.focusKey='';
 const sel=frame.querySelector('.object-list .selected');if(sel&&!S.drag)sel.scrollIntoView({block:'nearest'});
 if(S.flash){const el=frame.querySelector(`[data-field="${CSS.escape(S.flash)}"]`);if(el){el.classList.add('flash');el.scrollIntoView({block:'center'});}S.flash='';}
}
function header(){return `<header class="studio-header"><div class="brand"><div><span>3DGS <b>Perspectives</b></span><small>Studio</small></div></div><nav class="editor-menu-bar" aria-label="Editor menu">${['File','Edit','Add','View','Tools','Help'].map(m=>`<button title="Not part of this mockup" tabindex="-1">${m}</button>`).join('')}</nav><div class="project-name">${esc(T.title)}<span>${undoStack.length?'Unsaved changes':'Saved project'}</span></div><div class="actions"><button tabindex="-1">${icon('save')}Save</button><button tabindex="-1">Preview</button><button class="primary" tabindex="-1">${icon('ios_share')}Publish</button></div></header>`;}

function sidebar(){
 const tabs=[['scenes','Scenes'],['views','Views'],['bubbles','Bubbles'],['assets','Assets']];
 let body='';
 if(S.tab==='scenes')body=sceneList();else if(S.tab==='assets')body=assetList();else body=sceneScoped();
 return `<aside class="scene-sidebar"><div class="sidebar-heading"><h3>Tour browser</h3><button class="icon-button" aria-label="Hide browser panel" tabindex="-1">${icon('close')}</button></div>
 <div class="browser-tabs" role="tablist" aria-label="Browse tour objects">${tabs.map(([v,l])=>`<button role="tab" aria-selected="${S.tab===v}" class="${S.tab===v?'active':''}" data-act="tab" data-v="${v}">${l}</button>`).join('')}</div>
 ${body}<div class="mk-sr" id="mk-live" role="status" aria-live="polite"></div>
 <div class="sidebar-footer"><button data-act="settings">${icon('settings',18)}Tour settings</button><button tabindex="-1">${icon('schedule',18)}Import queue ${T.scenes.some(s=>s.replacing)?'1':''}</button></div></aside>`;
}
function sceneList(){
 const q=S.query.trim().toLowerCase(),rows=T.scenes.map((s,i)=>({s,i})).filter(({s})=>!q||s.name.toLowerCase().includes(q));
 const html=rows.map(({s,i})=>{
  const sel=s.id===S.sceneId,start=s.id===T.startId,ren=S.renaming?.type==='scene'&&S.renaming.id===s.id;
  const detail=s.missing?'Scene files missing':s.replacing?`Replacing scene files \u00b7 ${s.replacing}%`:`${s.views.length} views \u00b7 ${s.bubbles.length} bubbles`;
  const pills=`${start?'<span class="pill start">Start</span>':''}${s.missing?'<span class="pill missing">Missing</span>':''}`;
  const name=ren?`<input class="rename-input" data-focus="rename" aria-label="Scene name" value="${esc(S.renaming.value)}">${S.renaming.error?`<span class="rename-error" role="alert">${esc(S.renaming.error)}</span>`:''}`:`<strong title="${esc(s.name)}">${esc(s.name)}</strong><small class="line2">${pills}<span>${detail}</span></small>`;
  const label=`${i+1}. ${s.name}${start?', start scene':''}${s.missing?', scene files missing':''}`;
  return `<div class="object-row scene-row ${sel?'selected':''} ${ren?'renaming':''}" role="option" aria-selected="${sel}" aria-label="${esc(label)}" title="${q?'Clear the search to change the order.':'Drag to change the order visitors see. Right-click for more.'}" tabindex="${sel?0:-1}" data-row="scene" data-id="${s.id}" data-focus="scene:${s.id}"><span class="thumb-wrap"><img src="${scenePic(s.pal)}" alt=""><span class="num">${i+1}</span></span><span class="row-text">${name}</span>${ren?'':`<button class="row-more" aria-label="More for ${esc(s.name)}" aria-haspopup="menu" aria-expanded="${S.menu?.id===s.id}" tabindex="${sel?0:-1}" data-act="more" data-type="scene" data-id="${s.id}" data-focus="more:${s.id}">${icon('more_horiz',18)}</button>`}</div>`;}).join('');
 return `<label class="browser-search">${icon('search',18)}<input type="search" aria-label="Search scenes" placeholder="Search scenes" value="${esc(S.query)}" data-act="query" data-focus="query"></label>
 <div class="object-list ${q?'filtered':''}" role="listbox" aria-label="Scenes, in the order visitors see them" id="scene-list">${html||`<p class="list-empty">${T.scenes.length?'No scene has that name.':'No scenes yet. Add the first one with New scene.'}</p>`}</div>
 <small class="browser-count">${rows.length} of ${T.scenes.length} scenes</small>
 <div class="browser-add"><button tabindex="-1">${icon('add',18)}New scene</button></div>`;
}
function visibleAssets(){
 const q=S.query.trim().toLowerCase();
 return T.assets.filter(a=>{const st=assetState(a);if(S.filter==='unused'&&st!=='unused'&&!(a.missing&&!a.uses.length))return false;if(S.filter==='missing'&&!a.missing)return false;if(S.filter==='all'&&a.group==='old')return false;return !q||a.name.toLowerCase().includes(q);});
}
function assetList(){
 const all=T.assets.filter(a=>a.group!=='old'),unused=T.assets.filter(a=>!a.uses.length).length,missing=T.assets.filter(a=>a.missing).length;
 if(S.filter==='unused'&&!unused||S.filter==='missing'&&!missing)S.filter='all';
 const shown=visibleAssets();
 const chips=`<div class="chips" role="group" aria-label="Show">${[['all','All'],['unused',`Not used ${unused}`],['missing',`Missing ${missing}`]].filter(([v])=>v==='all'||(v==='unused'?unused:missing)).map(([v,l])=>`<button class="${S.filter===v?'active':''}" aria-pressed="${S.filter===v}" data-act="filter" data-v="${v}">${l}</button>`).join('')}</div>`;
 let html='';
 for(const g of GROUPS){const items=shown.filter(a=>a.group===g[0]).sort((a,b)=>a.name.localeCompare(b.name));if(!items.length)continue;const open=!S.collapsed[g[0]];
  html+=`<button class="group-head" aria-expanded="${open}" data-act="group" data-v="${g[0]}" aria-label="${g[1]}, ${items.length}, ${open?'collapse':'expand'}">${icon('expand_more',14)}${g[1]}<span class="count">${items.length}</span></button>`;
  if(open)html+=items.map(a=>assetRow(a)).join('');}
 const empty=!T.assets.length?'No assets yet. Pictures, sounds, videos and objects you add to scenes, bubbles and branding appear here, with where each is used.':'No asset has that name.';
 const bulk=S.filter==='unused'?`<button data-act="delete-all">${icon('delete',18)}Delete all not used\u2026</button>`:`<button data-act="add-files" title="Add pictures, sounds, videos, objects or pages. They wait here until you use them.">${icon('add',18)}Add files\u2026</button>`;
 return `<label class="browser-search">${icon('search',18)}<input type="search" aria-label="Search assets" placeholder="Search assets" value="${esc(S.query)}" data-act="query" data-focus="query"></label>${T.assets.length?chips:''}
 <div class="object-list" role="listbox" aria-label="Assets" id="asset-list">${html||`<p class="list-empty">${empty}</p>`}</div>
 <small class="browser-count">${shown.length} of ${all.length} assets</small><div class="browser-add">${bulk}</div>`;
}
function assetRow(a){
 const sel=a.id===S.assetId,ren=S.renaming?.type==='asset'&&S.renaming.id===a.id,st=assetState(a);
 const n=a.uses.length,detail=`${a.size?fmt(a.size)+' \u00b7 ':''}${n?n+(n===1?' place':' places'):'Not used'}`;
 const name=ren?`<input class="rename-input" data-focus="rename" aria-label="Asset name" value="${esc(S.renaming.value)}">${S.renaming.error?`<span class="rename-error" role="alert">${esc(S.renaming.error)}</span>`:''}`:`<strong title="${esc(a.name)}">${esc(a.name)}</strong><small class="line2">${st==='missing'||st==='large'?pill(st):''}<span>${detail}</span></small>`;
 return `<div class="object-row asset-row ${sel?'selected':''} ${ren?'renaming':''}" role="option" aria-selected="${sel}" aria-label="${esc(a.name+', '+G[a.group].kind+', '+detail.replace(/\u00b7/g,',')+(st==='missing'?', missing':st==='large'?', too large for GitHub':''))}" tabindex="${sel?0:-1}" data-row="asset" data-id="${a.id}" data-focus="asset:${a.id}">${thumb(a)}<span class="row-text">${name}</span>${ren?'':`<button class="row-more" aria-label="More for ${esc(a.name)}" aria-haspopup="menu" aria-expanded="${S.menu?.id===a.id}" tabindex="${sel?0:-1}" data-act="more" data-type="asset" data-id="${a.id}" data-focus="more:${a.id}">${icon('more_horiz',18)}</button>`}</div>`;
}
function sceneScoped(){
 const s=sceneById(S.sceneId);if(!s)return `<p class="list-empty">Select a scene.</p>`;
 const rows=S.tab==='views'?s.views.map(v=>`<div class="object-row ${S.viewName===v&&S.insp==='view'?'selected':''}" data-act="view" data-v="${esc(v)}" tabindex="-1"><span class="thumb icon">${icon('photo',18)}</span><span class="row-text"><strong>${esc(v)}</strong><small>Listed</small></span></div>`).join('')
  :s.bubbles.map(b=>`<div class="object-row ${S.bubbleId===b.id&&S.insp==='bubble'?'selected':''}" data-act="bubble" data-v="${b.id}" tabindex="-1"><span class="thumb icon">${icon(b.type==='object'?'view_in_ar':b.type==='scene'?'image_arrow_up':'chat_info',18)}</span><span class="row-text"><strong>${esc(b.label)}</strong><small>${b.type==='object'?'Object inspector':b.type==='scene'?'Scene link':'Information'}</small></span></div>`).join('');
 return `<small class="browser-context">${esc(s.name)}</small><label class="browser-search">${icon('search',18)}<input type="search" placeholder="Search ${S.tab}" aria-label="Search ${S.tab}" tabindex="-1"></label><div class="object-list">${rows}</div><small class="browser-count">${S.tab==='views'?s.views.length:s.bubbles.length} ${S.tab}</small>`;
}

function workspace(scene){
 const st=undoStack.length,rd=redoStack.length;
 let canvas='';
 if(!T.scenes.length)canvas=`<div class="empty-state"><div class="eyebrow">YOUR WORLD, CONNECTED</div><h1>Add your first scene.</h1><p>Add a compact single-file SOG scene, a streamed SOG folder, or convert a Gaussian splat PLY file. Your originals stay untouched.</p></div>`;
 else if(scene?.missing)canvas=`<div class="unavailable"><div class="eyebrow">SCENE RETAINED</div><h2>Rendering unavailable</h2><p>Studio can\u2019t find this scene\u2019s files. They were in E:\\Scans 2024\\Customs house.</p><p class="muted">Your scene settings, views, bubbles and collision data remain editable.</p><div class="actions"><button data-act="find-scene" data-id="${scene.id}">Find scene files\u2026</button><button data-act="replace-scene" data-id="${scene.id}">Replace scene files\u2026</button></div></div>`;
 if(scene)canvas+=`<div class="canvas-badge"><span class="dot"></span>Scene workspace \u00b7 ${scene.file.kind.toUpperCase()} / RADIX</div><div class="canvas-tools">${['photo_camera','add','chat_info','center_focus_strong'].map(n=>`<button class="icon-button" tabindex="-1" aria-label="${n}">${icon(n,18)}</button>`).join('')}</div><div class="editor-modes"><button class="active" tabindex="-1">${icon('photo',16)}Viewpoints</button><button tabindex="-1">${icon('directions_walk',16)}Walk</button><button tabindex="-1">${icon('drone',16)}Free fly</button></div>`;
 return `<section class="workspace"><div class="workspace-toolbar"><small>Edit scene</small><span>${esc(scene?.name||'Your next destination')}</span><div class="actions"><button class="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" data-act="undo" ${st?'':'disabled'}>${icon('undo',18)}</button><button class="icon-button" aria-label="Redo" title="Redo (Ctrl+Y)" data-act="redo" ${rd?'':'disabled'}>${icon('redo',18)}</button></div></div><div class="canvas-wrap">${canvas}</div><footer class="statusbar"><span class="status-text">${icon('schedule',16)}<span role="status">${esc(S.status)}</span></span><small>Y-UP \u00b7 METERS \u00b7 RADIX PREVIEW</small></footer></section>`;
}

function inspector(scene){
 const tabs=[['scene','Scene'],['collision','Collision'],['view','View'],['bubble','Bubble'],['asset','Asset']];
 let body='';
 if(S.insp==='asset')body=assetInspector();
 else if(S.insp==='bubble')body=bubbleInspector(scene);
 else if(S.insp==='view')body=viewInspector(scene);
 else if(S.insp==='collision')body=`<p class="muted">Collision is not part of this design.</p>`;
 else body=sceneInspector(scene);
 return `<aside class="inspector" id="inspector"><div class="inspector-tabs">${tabs.map(([v,l])=>`<button class="${S.insp===v?'active':''}" data-act="insp" data-v="${v}">${l}</button>`).join('')}<button class="icon-button" aria-label="Hide inspector panel" tabindex="-1">${icon('close',18)}</button></div><div class="inspector-body">${body}</div></aside>`;
}
const section=(title,ic,inner,open=true)=>`<section class="insp-section ${open?'':'closed'}"><header>${icon(ic,18)}${title}</header>${open?`<div class="body">${inner}</div>`:''}</section>`;
function sceneInspector(s){
 if(!s)return `<p class="muted">Select or add a scene.</p>`;
 const f=s.file;
 return `<div class="eyebrow">SCENE PROPERTIES</div><label class="field"><span>Name</span><input value="${esc(s.name)}" data-act="scene-name" data-id="${s.id}"></label>
 ${section('Scene files','folder_open',`<p class="scene-files-line"><b>${esc(f.name)}</b> \u00b7 ${f.kind}${f.size?' \u00b7 '+fmt(f.size):''}<br><span class="muted">${s.missing?'<span class="pill missing">Missing</span> ':''}${esc(f.where)}</span></p><div class="actions">${s.missing?`<button data-act="find-scene" data-id="${s.id}">Find scene files\u2026</button>`:''}<button data-act="replace-scene" data-id="${s.id}" ${s.replacing?'disabled title="Already replacing"':''}>${icon('refresh',16)}Replace scene files\u2026</button></div>`)}
 ${section('Background','panorama',s.bg?assetField(`bg:${s.id}`,s.bg==='splat'?'bgsplats':'images',s.bg==='splat'?'Background splat':'360\u00b0 panorama'):'<p class="muted">Solid colour.</p>',!!s.bg)}
 ${section('Scene picture','image','',false)}${section('Navigation & starts','directions_walk','',false)}${section('Bubble overrides','chat_info','',false)}
 ${section('Scene audio','volume_up',assetField(`sound:${s.id}`,'sounds','Sound')+`<label class="field" style="margin-bottom:0"><span>Volume \u00b7 80%</span><input type="range" value="80" tabindex="-1" style="padding:0"></label>`)}
 <p class="muted" style="margin-top:18px">Order, start scene, duplicate and delete are in the scene list: right-click a scene or use its \u2026 button.</p>`;
}
function bubbleInspector(s){
 const b=s?.bubbles.find(b=>b.id===S.bubbleId);
 if(!b)return `<div class="eyebrow">FLOATING BUBBLES</div><h2>Select a bubble</h2><p class="muted">Select a bubble in the browser or add information at your current view.</p>`;
 const key=`bubble:${s.id}:${b.id}`;
 let content='';
 if(b.type==='object')content=assetField(key,'objects','Object')+`<p class="muted">Visitors can turn the object and read its story.</p>`;
 else if(b.type==='scene')content=`<label class="field"><span>Destination</span><select tabindex="-1"><option>${esc(sceneById(b.target)?.name||'')}</option></select></label>`;
 else if(b.place==='image')content=`<label class="field"><span>Text</span><input value="${esc(b.label)}: a short story for visitors." tabindex="-1"></label>`+assetField(key,'images','Image');
 else if(b.place==='video')content=assetField(key,'videos','Video');
 else content=assetField(key,'docs','Link');
 return `<div class="eyebrow">FLOATING BUBBLES</div><h2>${esc(b.label)}</h2><label class="field"><span>Bubble type</span><select tabindex="-1"><option>${b.type==='object'?'Object inspector':b.type==='scene'?'Change scene':'Content'}</option></select></label>${section(b.type==='object'?'Object':'Content',b.type==='object'?'view_in_ar':'chat_info',content)}`;
}
function viewInspector(s){
 if(!s||!S.viewName)return `<p class="muted">Select a view.</p>`;
 return `<div class="eyebrow">VIEWPOINT</div><h2>${esc(S.viewName)}</h2>${section('View audio','volume_up',assetField(`viewsound:${s.id}:${S.viewName}`,'sounds','Sound'))}`;
}
function assetField(key,group,label){
 const a=assetFor(key),others=a?a.uses.length-1:0;
 const detail=a?(a.missing?'<span class="pill missing">Missing</span>':`${fmt(a.size)}${others?` \u00b7 also used in ${others} other place${others>1?'s':''}`:''}`):'';
 const acts=`${a&&a.missing?`<button class="link-btn" data-act="find" data-id="${a.id}">Find file\u2026</button>`:''}<button class="link-btn choose" data-act="choose" data-key="${esc(key)}" data-group="${group}" aria-haspopup="dialog" aria-label="Choose ${esc(label.toLowerCase())}\u2026" data-focus="choose:${esc(key)}">Choose\u2026</button>${a?`<button class="link-btn clear" aria-label="Remove from here" title="Remove from here" data-act="clear-field" data-key="${esc(key)}">${icon('close',15)}</button>`:''}`;
 return `<div class="af-wrap"><div class="af-head"><span>${label}</span>${acts}</div><div class="asset-field ${a?'':'empty'}" data-field="${esc(key)}" title="Drop a file here to use it">${a?thumb(a):`<span class="thumb icon">${icon(G[group].icon,18)}</span>`}<span class="af-text">${a?`<button class="af-name" data-act="show-asset" data-id="${a.id}" title="Show in Assets">${esc(a.name)}</button><small>${detail}</small>`:`<span class="af-name">No ${G[group].kind.toLowerCase()} chosen</span><small>Drop a file here to use it</small>`}</span></div></div>`;
}
function assetInspector(){
 const a=assetById(S.assetId);
 if(!a)return `<div class="eyebrow">ASSET</div><p class="muted">Select an asset in the list to see where it is used.</p>`;
 const st=assetState(a),n=a.uses.length;
 const preview=a.missing?`<span class="big-icon">${icon('error',56)}</span>`:a.art?`<img src="${art(a.art)}" alt="">`:`<span class="big-icon">${icon(G[a.group].icon,56)}</span>`;
 const action=a.group==='objects'?'<button class="preview-action" tabindex="-1">Open in object inspector</button>':a.group==='sounds'||a.group==='videos'?`<button class="preview-action" tabindex="-1">${icon('chevron_right',16)}Play</button>`:'';
 let note='';
 if(st==='missing')note=`<div class="state-note missing" role="status">Studio can\u2019t find this file. It was in ${esc(a.where.replace('Linked from ',''))}. Every place that uses it shows nothing until you find it.<div class="actions"><button data-act="find" data-id="${a.id}">${icon('folder_open',16)}Find file\u2026</button></div></div>`;
 else if(st==='large')note=`<div class="state-note large">${fmt(a.size)} is more than GitHub accepts (100 MB per file). Publishing to GitHub stops at this file. Use a smaller file, or publish with Cloudflare.</div>`;
 else if(!n)note=`<div class="state-note">${a.undoKeep?'Not used. Undo can still bring it back, so it is kept until you close the project.':'Not used. It stays in the project until you delete it.'}</div>`;
 const facts=[['Kind',kindOf(a)+(a.ext?` (.${a.ext})`:'')],['Size',fmt(a.size)||'\u2026'],['Where',a.where]];
 const extra=dest()==='cloudflare'&&a.size>25*MB?`<p class="muted">Over 25 MB: Cloudflare keeps it in its storage. Studio does this for you.</p>`:'';
 const obj=a.group==='objects'?`<p class="muted">Visitors can turn this object in the object inspector. The scene stays in memory while they do, so keep objects small.</p>`:'';
 const used=n?`<h3 class="small">Used in</h3><div class="used-in" id="used-in">${a.uses.map(k=>{const p=place(k);return `<button data-act="jump" data-key="${esc(k)}" aria-label="Go to ${esc(p.text)}">${icon(p.icon,16)}<span>${esc(p.text)}</span>${icon('chevron_right',16)}</button>`;}).join('')}</div>`:'';
 const del=n?`<button class="danger" data-act="remove" data-id="${a.id}">${icon('delete',16)}Remove from tour\u2026</button>`:`<button class="danger" data-act="delete" data-id="${a.id}" ${a.undoKeep?'disabled title="Undo can still bring this back. It can be deleted after you close the project."':''}>${icon('delete',16)}Delete\u2026</button>`;
 return `<div class="eyebrow">ASSET</div><h2 title="${esc(a.name)}">${esc(a.name)}</h2><div class="asset-preview">${preview}${action}</div>
 <dl class="facts">${facts.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${note}${st!=='missing'&&n?`<p class="muted" style="margin:0">Used in ${n} place${n>1?'s':''}.</p>`:''}${extra}${obj}${used}
 <hr style="border:0;border-top:1px solid var(--border);margin:16px 0 12px"><div class="actions">${a.group==='old'?'':`<button data-act="replace" data-id="${a.id}">${icon('refresh',16)}Replace\u2026</button>`}<button data-act="rename" data-type="asset" data-id="${a.id}">${icon('edit',16)}Rename</button><button data-act="reveal" data-id="${a.id}" ${a.missing?'disabled title="Studio can\u2019t find this file"':''}>${icon('folder_open',16)}Show in folder</button>${del}</div>`;
}

/* ---------- menus ---------- */
function sceneMenu(s){
 const i=T.scenes.indexOf(s),locked=false;
 return [
  ...(s.missing?[{label:'Find scene files\u2026',icon:'folder_open',run:()=>findScene(s.id)},{sep:1}]:[]),
  {label:'Rename',icon:'edit',kbd:'F2',run:()=>startRename('scene',s.id)},
  {label:'Set as start scene',icon:'flag',disabled:s.id===T.startId,reason:'This is the start scene',run:()=>setStart(s.id)},
  {label:'Duplicate',icon:'content_copy',kbd:'Ctrl+D',run:()=>duplicate(s.id)},
  {label:'Move up',icon:'arrow_upward',kbd:'Alt+\u2191',disabled:i===0,reason:'Already first',run:()=>move(s.id,-1)},
  {label:'Move down',icon:'arrow_downward',kbd:'Alt+\u2193',disabled:i===T.scenes.length-1,reason:'Already last',run:()=>move(s.id,1)},
  {label:'Replace scene files\u2026',icon:'refresh',disabled:!!s.replacing,reason:'Already replacing',run:()=>replaceScene(s.id)},
  {label:'Show in folder',icon:'folder_open',disabled:!!s.missing,reason:'Studio can\u2019t find this scene\u2019s files',run:()=>{S.status=`(Mockup) File Explorer would open at ${s.file.where.replace(/^(Linked from|In) /,'')}, with ${s.file.name} selected.`;}},
  {sep:1},
  {label:'Delete scene\u2026',icon:'delete',kbd:'Delete',danger:1,run:()=>askDeleteScene(s.id)},
 ];
}
function assetMenu(a){
 const n=a.uses.length;
 return [
  ...(a.missing?[{label:'Find file\u2026',icon:'folder_open',run:()=>findFile(a.id)},{sep:1}]:[]),
  {label:'Rename',icon:'edit',kbd:'F2',run:()=>startRename('asset',a.id)},
  ...(a.group==='old'?[]:[{label:'Replace\u2026',icon:'refresh',run:()=>replaceAsset(a.id)}]),
  {label:'Show where it is used',icon:'search',disabled:!n,reason:'Not used anywhere',run:()=>{selectAsset(a.id);S.focusKey='asset:'+a.id;}},
  {label:'Show in folder',icon:'folder_open',disabled:!!a.missing,reason:'Studio can\u2019t find this file',run:()=>{S.status=`(Mockup) File Explorer would open at ${a.where.replace(/^(Linked from|In) /,'')}, with the file selected.`;}},
  {sep:1},
  n?{label:'Remove from tour\u2026',icon:'delete',kbd:'Delete',danger:1,run:()=>askRemove(a.id)}
   :{label:'Delete\u2026',icon:'delete',kbd:'Delete',danger:1,disabled:!!a.undoKeep,reason:'Undo can still bring this back. It can be deleted after you close the project.',run:()=>askDelete([a.id])},
 ];
}
function menuHtml(){
 const m=S.menu,item=m.type==='scene'?sceneById(m.id):assetById(m.id);if(!item)return '';
 const items=m.type==='scene'?sceneMenu(item):assetMenu(item);m.items=items;
 return `<div class="ctx-menu" role="menu" aria-label="${esc(item.name)}" style="left:${m.x}px;top:${m.y}px" id="ctx">${items.map((it,i)=>it.sep?'<div class="sep" role="separator"></div>':`<button role="menuitem" data-mi="${i}" ${it.disabled?`disabled title="${esc(it.reason||'')}" aria-description="${esc(it.reason||'')}"`:''} class="${it.danger?'menu-danger':''}">${icon(it.icon,20)}<span>${it.label}</span>${it.kbd?`<kbd>${it.kbd}</kbd>`:''}</button>`).join('')}</div>`;
}
function openMenu(type,id,x,y,returnKey){
 S.menu={type,id,x,y,returnKey};S.chooser=null;
 if(type==='scene')S.sceneId=id;else S.assetId=id;
 render();
 const el=frame.querySelector('#ctx'),fr=frame.getBoundingClientRect();
 if(el){const r=el.getBoundingClientRect();let nx=x,ny=y;if(r.right>fr.right-6)nx=Math.max(6,x-(r.right-fr.right)-6);if(r.bottom>fr.bottom-6)ny=Math.max(6,y-r.height);el.style.left=nx+'px';el.style.top=ny+'px';el.querySelector('button:not(:disabled)')?.focus();}
}
function closeMenu(){if(!S.menu)return;const k=S.menu.returnKey;S.menu=null;S.focusKey=k;render();}

/* ---------- actions ---------- */
function selectScene(id,insp=true){S.sceneId=id;if(insp)S.insp='scene';S.bubbleId='';}
function selectAsset(id){S.assetId=id;S.insp='asset';}
function move(id,d,announceIt=true){const i=T.scenes.findIndex(s=>s.id===id),j=i+d;if(j<0||j>=T.scenes.length)return;change(()=>{const [s]=T.scenes.splice(i,1);T.scenes.splice(j,0,s);});const s=sceneById(id);S.status=`Moved \u201c${s.name}\u201d to ${j+1} of ${T.scenes.length}.`;if(announceIt)announce(`${s.name}, ${j+1} of ${T.scenes.length}`);S.focusKey='scene:'+id;}
function moveTo(id,to){const i=T.scenes.findIndex(s=>s.id===id);if(to===i)return false;change(()=>{const [s]=T.scenes.splice(i,1);T.scenes.splice(to,0,s);});const s=sceneById(id);S.status=`Moved \u201c${s.name}\u201d to ${to+1} of ${T.scenes.length}.`;announce(`Dropped ${s.name} at ${to+1} of ${T.scenes.length}.`);return true;}
function setStart(id){change(()=>{T.startId=id;});S.status=`\u201c${sceneById(id).name}\u201d is now the start scene. Visitors begin here.`;S.focusKey='scene:'+id;}
let counter=100;
function duplicate(id){
 const s=sceneById(id),nid='s'+(++counter),map={};
 change(()=>{const c=JSON.parse(JSON.stringify(s));c.id=nid;c.name=s.name+' copy';c.missing=s.missing;delete c.replacing;c.bubbles.forEach(b=>{const o=b.id;b.id='b'+(++counter);map[o]=b.id;});T.scenes.splice(T.scenes.indexOf(s)+1,0,c);
  for(const a of T.assets)for(const k of [...a.uses]){const p=k.split(':');if(p[1]===id){p[1]=nid;if(p[0]==='bubble')p[2]=map[p[2]];a.uses.push(p.join(':'));}}});
 S.sceneId=nid;S.insp='scene';S.status=`Duplicated \u201c${s.name}\u201d. The copy uses the same scene files.`;startRename('scene',nid,true);
}
function startRename(type,id,noRender){const item=type==='scene'?sceneById(id):assetById(id);S.renaming={type,id,value:item.name,error:''};if(type==='scene'){S.tab='scenes';S.sceneId=id;}else{S.tab='assets';S.assetId=id;}S.focusKey='rename';S.menu=null;if(!noRender)render();}
function commitRename(){
 const r=S.renaming;if(!r)return;const v=r.value.trim(),item=r.type==='scene'?sceneById(r.id):assetById(r.id);
 if(!v){r.error=r.type==='scene'?'Give the scene a name.':'Give it a name.';S.focusKey='rename';render();return;}
 const clash=r.type==='scene'?T.scenes.find(s=>s.id!==r.id&&s.name.toLowerCase()===v.toLowerCase()):T.assets.find(a=>a.id!==r.id&&a.group===item.group&&a.name.toLowerCase()===v.toLowerCase());
 if(clash){r.error=r.type==='scene'?`Another scene is already called \u201c${clash.name}\u201d.`:`Another ${G[item.group].kind.toLowerCase()} is already called \u201c${clash.name}\u201d.`;S.focusKey='rename';render();return;}
 if(v!==item.name){change(()=>{(r.type==='scene'?sceneById(r.id):assetById(r.id)).name=v;});S.status=`Renamed to \u201c${v}\u201d.`;}
 S.renaming=null;S.focusKey=(r.type==='scene'?'scene:':'asset:')+r.id;render();
}
function cancelRename(){const r=S.renaming;S.renaming=null;S.focusKey=r?(r.type==='scene'?'scene:':'asset:')+r.id:'';render();}
function askDeleteScene(id){S.dialog={kind:'delete-scene',id};S.menu=null;}
function deleteScene(id){
 const s=sceneById(id),i=T.scenes.indexOf(s);
 change(()=>{T.scenes.splice(i,1);for(const o of T.scenes)o.bubbles=o.bubbles.filter(b=>!(b.type==='scene'&&b.target===id));
  for(const a of T.assets)a.uses=a.uses.filter(k=>k.split(':')[1]!==id);
  if(T.startId===id)T.startId=T.scenes[0]?.id||'';
  T.assets.push({id:'old-'+id+'-'+(++counter),group:'old',name:s.name+' scene files',ext:'',size:s.file.size,where:s.file.where,uses:[],undoKeep:true});});
 S.dialog=null;S.sceneId=T.scenes[Math.min(i,T.scenes.length-1)]?.id||'';S.status=`\u201c${s.name}\u201d deleted. Undo brings it back.`;S.focusKey=S.sceneId?'scene:'+S.sceneId:'';
}
function askRemove(id){S.dialog={kind:'remove',id};S.menu=null;}
function removeAsset(id){const a=assetById(id),n=a.uses.length;change(()=>{assetById(id).uses=[];assetById(id).undoKeep=true;});S.dialog=null;S.status=`\u201c${a.name}\u201d removed from ${n} place${n>1?'s':''}. The file is still in the project. Undo puts it back.`;S.focusKey='asset:'+id;}
function askDelete(ids){S.dialog={kind:'delete',ids};S.menu=null;}
function deleteFiles(ids){
 const del=ids.map(assetById).filter(a=>a&&!a.undoKeep),bytes=del.filter(a=>!a.where.startsWith('Linked')).reduce((t,a)=>t+(a.size||0),0);
 T.assets=T.assets.filter(a=>!del.includes(a));undoStack=undoStack.map(x=>{const t=JSON.parse(x);t.assets=t.assets.filter(a=>!del.some(d=>d.id===a.id));return JSON.stringify(t);});
 S.dialog=null;if(del.some(a=>a.id===S.assetId))S.assetId='';S.status=`Deleted ${del.length} file${del.length>1?'s':''} (${fmt(bytes)}) \u2014 they are in the Recycle Bin.`;
}
function replaceAsset(id){const a=assetById(id);S.menu=null;S.dialog={kind:'pick',title:`Replace \u201c${a.name}\u201d`,files:pickFiles(a.group),run:f=>doReplace(id,f)};}
function pickFiles(group){return ({objects:[['lighthouse-lens-cleaned.sog',31.2*MB],['lighthouse-lens-2026.sog',44*MB]],images:[['harbour-dawn-retouched.jpg',2.9*MB],['quay-1890.jpg',1.6*MB]],sounds:[['gulls-and-rigging-long.mp3',6.1*MB]],videos:[['lifeboat-1958-restored.mp4',58*MB]],docs:[['price-list-2026.pdf',.7*MB]],bgsplats:[['low-cloud-v2.sog',88*MB]]})[group]||[['replacement.sog',20*MB]];}
function doReplace(id,[file,size]){
 const a=assetById(id),n=a.uses.length,nid='a'+(++counter),was=a.name;
 change(()=>{const old=assetById(id),neu={...JSON.parse(JSON.stringify(old)),id:nid,size,file,where:'In the project folder',missing:false,undoKeep:false};old.uses=[];old.undoKeep=true;old.name=(old.file||old.name).replace(/\.[a-z0-9]+$/i,'')+' (old file)';old.missing=old.missing||false;T.assets.push(neu);});
 S.dialog=null;S.assetId=nid;S.insp='asset';S.status=`\u201c${was}\u201d replaced in ${n} place${n===1?'':'s'}. Undo puts the old file back.`;S.focusKey='asset:'+nid;
}
function findFile(id){const a=assetById(id);S.menu=null;S.dialog={kind:'pick',title:`Find \u201c${a.name}\u201d`,note:`It was in ${a.where.replace('Linked from ','')}.`,files:[['tide-table-1902.png  \u00b7  D:\\Archive\\Tide tables (moved)',3.8*MB]],run:()=>{const x=assetById(id);x.missing=false;x.where='Linked from D:\\Archive\\Tide tables (moved)';S.dialog=null;S.status=`Found \u201c${x.name}\u201d. Every place that uses it shows it again.`;S.focusKey='asset:'+id;}};}
function findScene(id){const s=sceneById(id);S.menu=null;S.dialog={kind:'pick',title:`Find the files of \u201c${s.name}\u201d`,note:`They were in ${s.file.where.replace('Linked from ','')}.`,files:[['meta.json  \u00b7  F:\\Scans\\Customs house',1.1*1024*MB]],run:()=>{const x=sceneById(id);x.missing=false;x.file.size=1.1*1024*MB;x.file.where='Linked from F:\\Scans\\Customs house';S.dialog=null;S.status=`Found the files of \u201c${x.name}\u201d.`;}};}
function replaceScene(id){S.menu=null;S.dialog={kind:'replace-scene',id};}
function addFiles(){S.dialog={kind:'pick',title:'Add files',multi:true,files:[['Net loft interior.jpg',2.9*MB,'images','loft'],['Foghorn.mp3',1.3*MB,'sounds'],['Capstan.sog',18.6*MB,'objects']],run:()=>{const ids=[];for(const [f,size,group,artName] of S.dialog.files){const id='a'+(++counter);ids.push(id);T.assets.push({id,group,name:f.replace(/\.[a-z0-9]+$/i,''),ext:f.split('.').pop(),size,where:'In the project folder',uses:[],art:artName});}S.dialog=null;S.filter='unused';S.assetId=ids[0];S.insp='asset';S.status='Added 3 files. They are under Not used until you use them.';S.focusKey='asset:'+ids[0];}};}
function jump(key){
 const p=place(key);
 if(p.kind==='bubble'){S.tab='bubbles';S.sceneId=p.scene.id;S.bubbleId=p.bubble.id;S.insp='bubble';}
 else if(p.kind==='viewsound'){S.tab='views';S.sceneId=p.scene.id;S.viewName=p.view;S.insp='view';}
 else if(p.kind==='sound'||p.kind==='bg'||p.kind==='pic'){S.tab='scenes';S.sceneId=p.scene.id;S.insp='scene';}
 else {S.settings=true;}
 S.flash=key;S.status=`${p.text}.`;
}
function choose(key,assetId){const old=assetFor(key),neu=assetById(assetId);if(old===neu){S.chooser=null;return;}change(()=>{if(old)assetById(old.id).uses=assetById(old.id).uses.filter(k=>k!==key);assetById(assetId).uses.push(key);});S.chooser=null;S.status=`${place(key).text} now uses \u201c${neu.name}\u201d.`;S.flash=key;S.focusKey='choose:'+key;}
function clearField(key){const a=assetFor(key);if(!a)return;change(()=>{assetById(a.id).uses=assetById(a.id).uses.filter(k=>k!==key);});S.status=`\u201c${a.name}\u201d removed from ${place(key).text}.${a.uses.length?'':' It is now under Not used.'}`;}

/* ---------- dialogs ---------- */
function dialogHtml(){
 const d=S.dialog;
 if(d.kind==='delete-scene'){
  const s=sceneById(d.id),links=T.scenes.flatMap(o=>o.id===s.id?[]:o.bubbles.filter(b=>b.type==='scene'&&b.target===s.id).map(b=>`${o.name} \u203a \u201c${b.label}\u201d`));
  const next=T.scenes.find(o=>o.id!==s.id);
  return modal('DELETE SCENE',`Delete \u201c${esc(s.name)}\u201d?`,`<p>Its ${s.views.length} views and ${s.bubbles.length} bubbles go with it.</p>${s.id===T.startId&&next?`<p><b>It is the start scene:</b> visitors will begin at \u201c${esc(next.name)}\u201d instead.</p>`:''}${!next?'<p>It is the only scene, so the tour will have none until you add one.</p>':''}${links.length?`<p>${links.length} bubbles in other scenes lead here and will be removed:</p><ul class="place-list">${links.map(l=>`<li>${icon('image_arrow_up',16)}<span>${esc(l)}</span></li>`).join('')}</ul>`:''}${s.replacing?'<p>Its replacement, still running, stops.</p>':''}<p class="muted">Its files stay in the project folder, under Assets \u203a Not used, until you delete them. Undo brings the scene back.</p>`,
   `<button class="danger" data-act="confirm-delete-scene">Delete scene</button><button data-act="dlg-cancel" data-focus="dlg-safe">Keep scene</button>`);
 }
 if(d.kind==='remove'){
  const a=assetById(d.id),n=a.uses.length;
  return modal('REMOVE FROM TOUR',`Remove \u201c${esc(a.name)}\u201d from the tour?`,`<p>It is used in ${n} place${n>1?'s':''}. Each one loses it:</p><ul class="place-list">${a.uses.map(k=>{const p=place(k);return `<li>${icon(p.icon,16)}<span><b>${esc(p.text)}</b>: ${removeLine(p)}</span></li>`;}).join('')}</ul><p class="muted">The file stays in the project and is listed under Not used. Undo puts it back everywhere.</p>`,
   `<button class="danger" data-act="confirm-remove">Remove from tour</button><button data-act="dlg-cancel" data-focus="dlg-safe">Keep it</button>`);
 }
 if(d.kind==='delete'){
  const list=d.ids.map(assetById),kept=list.filter(a=>a.undoKeep),go=list.filter(a=>!a.undoKeep),linked=go.filter(a=>a.where.startsWith('Linked')),inside=go.filter(a=>!a.where.startsWith('Linked')),bytes=inside.reduce((t,a)=>t+(a.size||0),0);
  const one=list.length===1;
  return modal('DELETE FILES',one?`Delete \u201c${esc(list[0].name)}\u201d?`:`Delete ${go.length} files that are not used?`,`<ul class="file-list">${list.slice(0,8).map(a=>`<li class="${a.undoKeep?'kept':''}"><span>${esc(a.name)}</span><span>${fmt(a.size)}</span></li>`).join('')}${list.length>8?`<li><span>and ${list.length-8} more</span><span></span></li>`:''}</ul>${inside.length?`<p>Files in the project folder go to the Recycle Bin (${fmt(bytes)}).</p>`:''}${linked.length?`<p>${linked.length} of them ${linked.length>1?'are':'is'} in other folders on this computer. Studio only takes ${linked.length>1?'them':'it'} off this list and leaves the file${linked.length>1?'s':''} where ${linked.length>1?'they are':'it is'}.</p>`:''}${kept.length?`<p>${kept.length} of them can still come back with Undo, so ${kept.length>1?'they are':'it is'} kept until you close the project.</p>`:''}<p class="muted">Versions saved in Tour history keep their own copies. You can\u2019t undo this in Studio. You can restore the files from the Recycle Bin.</p>`,
   `<button class="danger" data-act="confirm-delete" ${go.length?'':'disabled'}>${one?'Delete file':`Delete ${go.length} files`}</button><button data-act="dlg-cancel" data-focus="dlg-safe">${one?'Keep it':'Keep them'}</button>`);
 }
 if(d.kind==='pick'){
  return `<div class="modal-shade"><section class="dialog standin" role="dialog" aria-modal="true" aria-label="${esc(d.title)}"><div class="eyebrow">STAND-IN FOR THE WINDOWS FILE DIALOG</div><h2>${esc(d.title)}</h2>${d.note?`<p class="muted">${esc(d.note)}</p>`:''}${d.files.map(([f,size],i)=>`<button class="standin-file" data-act="pick" data-i="${i}" ${d.multi?'disabled':''}>${icon(d.multi?'check_circle':'folder_open',18)}<span>${esc(f)}</span><small>${fmt(size)}</small></button>`).join('')}<div class="actions">${d.multi?'<button class="primary" data-act="pick" data-i="0">Open</button>':''}<button data-act="dlg-cancel" data-focus="dlg-safe">Cancel</button></div></section></div>`;
 }
 if(d.kind==='replace-scene'){
  const s=sceneById(d.id);
  return modal('',`Replace scene files`,`<p>Choose a replacement for \u201c${esc(s.name)}\u201d in the same coordinate system. Views, stories, links, alignment, audio and colliders are preserved. The old files stay active until the new ones are ready, then wait under Assets \u203a Not used.</p>${section('Use an existing SOG scene','folder_open','<p class="muted" style="margin-top:0">Choose a standalone .sog or select meta.json or lod-meta.json from a SOG folder.</p><div class="actions"><button data-act="replace-scene-go">Choose .sog &amp; replace</button><button data-act="replace-scene-go">Choose SOGS &amp; replace</button></div>')}${section('Use a scene on the web','link','',false)}${section('Convert a PLY','refresh','',false)}<p class="muted">This dialog is today\u2019s, renamed from \u201cReplace scene splat\u201d.</p>`,`<button data-act="dlg-cancel" data-focus="dlg-safe">Cancel</button>`);
 }
 return '';
}
const modal=(eyebrow,title,body,buttons)=>`<div class="modal-shade"><section class="dialog" role="dialog" aria-modal="true" aria-label="${title.replace(/<[^>]+>/g,'')}">${eyebrow?`<div class="eyebrow">${eyebrow}</div>`:''}<h2>${title}</h2>${body}<div class="actions">${buttons}</div></section></div>`;
function settingsHtml(){
 return `<div class="modal-shade"><section class="dialog" role="dialog" aria-modal="true" aria-label="Tour settings"><header><h2>Tour settings</h2><button class="icon-button" aria-label="Close settings" data-act="settings-close" data-focus="dlg-safe">${icon('close',18)}</button></header><label class="field"><span>Title</span><input value="${esc(T.title)}" tabindex="-1"></label>${assetField('cover','images','Cover image')}<h3 class="small">Branding</h3>${assetField('logo','images','Logo')}${assetField('favicon','images','Browser icon')}${assetField('share','images','Share image')}<p class="muted">The start scene is chosen in the scene list: right-click a scene, then Set as start scene.</p></section></div>`;
}
function chooserHtml(){
 const c=S.chooser,cur=assetFor(c.key),items=T.assets.filter(a=>a.group===c.group&&(!c.q||a.name.toLowerCase().includes(c.q.toLowerCase())));
 const kind=G[c.group].kind.toLowerCase();
 return `<div class="chooser" role="dialog" aria-label="Choose ${ARTICLE[c.group]||kind}" style="left:${c.x}px;top:${c.y}px" id="chooser">${T.assets.filter(a=>a.group===c.group).length>8?`<label class="browser-search">${icon('search',16)}<input data-act="chooser-q" placeholder="Find ${ARTICLE[c.group]}" value="${esc(c.q||'')}"></label>`:''}<div class="opts" role="listbox">${items.map(a=>{const n=a.uses.length;return `<button class="opt" role="option" aria-selected="${a===cur}" data-act="choose-opt" data-id="${a.id}">${thumb(a)}<span class="t"><strong>${esc(a.name)}</strong><small>${fmt(a.size)} \u00b7 ${a.missing?'Missing':n?n+(n>1?' places':' place'):'Not used'}</small></span><span class="tick">${a===cur?'\u2713':''}</span></button>`;}).join('')}</div><div class="sep"></div><button class="act" data-act="chooser-add">${icon('add',18)}&nbsp;Add a new ${kind} file\u2026</button>${c.group==='objects'?`<button class="act" data-act="chooser-add">${icon('refresh',18)}&nbsp;Convert from PLY\u2026</button>`:''}${['images','sounds','videos','docs'].includes(c.group)?`<button class="act" data-act="chooser-add">${icon('link',18)}&nbsp;Use a web address\u2026</button>`:''}</div>`;
}

/* ---------- the scene behind ---------- */
function drawStage(scene){
 const c=frame.querySelector('#stage');if(!c)return;const w=c.width=1280,h=c.height=800,ctx=c.getContext('2d');
 if(!scene||scene.missing){ctx.fillStyle='#0b151d';ctx.fillRect(0,0,w,h);ctx.strokeStyle='rgba(90,180,190,.18)';for(let i=0;i<30;i++){ctx.beginPath();ctx.moveTo(640+(i-15)*30,470);ctx.lineTo(640+(i-15)*140,800);ctx.stroke();}for(let y=470;y<800;y+=(y-440)/5){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}return;}
 harbour(ctx,w,h,palettes[scene.pal%palettes.length]);
}

/* ---------- drag (pointer) ---------- */
function dropIndex(list,y,dragId){const rows=[...list.querySelectorAll('.scene-row')].filter(r=>r.dataset.id!==dragId);let i=0;for(const r of rows){const b=r.getBoundingClientRect();if(y>b.top+b.height/2)i++;}return {i,rows};}
function placeLine(list,i,rows){let line=frame.querySelector('.drop-line');if(!line){line=document.createElement('div');line.className='drop-line';frame.appendChild(line);}const fr=frame.getBoundingClientRect(),lb=list.getBoundingClientRect();let y;if(!rows.length)y=lb.top+4;else if(i<rows.length)y=rows[i].getBoundingClientRect().top-3;else y=rows[rows.length-1].getBoundingClientRect().bottom+1;line.style.top=(y-fr.top)+'px';line.style.left=(lb.left-fr.left+4)+'px';line.style.width=(lb.width-8)+'px';}
function makeGhost(row){const g=row.cloneNode(true);g.classList.add('drag-ghost');g.removeAttribute('data-focus');g.removeAttribute('tabindex');const fr=frame.getBoundingClientRect(),b=row.getBoundingClientRect();g.style.width=b.width+'px';g.style.left=(b.left-fr.left+6)+'px';g.style.top=(b.top-fr.top)+'px';frame.appendChild(g);return g;}
let suppressClick=false;
frame.addEventListener('pointerdown',e=>{
 const row=e.target.closest('.scene-row');if(!row||e.button!==0||e.target.closest('.row-more,input')||S.renaming||S.query.trim())return;
 S.drag={id:row.dataset.id,x:e.clientX,y:e.clientY,started:false,off:e.clientY-row.getBoundingClientRect().top};
});
window.addEventListener('pointermove',e=>{
 const d=S.drag;if(!d)return;
 if(!d.started){if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<4)return;d.started=true;const row=frame.querySelector(`.scene-row[data-id="${d.id}"]`);d.ghost=makeGhost(row);row.classList.add('drag-source');const i=T.scenes.findIndex(s=>s.id===d.id);announce(`Picked up ${sceneById(d.id).name}, ${i+1} of ${T.scenes.length}.`);}
 const fr=frame.getBoundingClientRect(),list=frame.querySelector('#scene-list');d.ghost.style.top=(e.clientY-fr.top-d.off)+'px';
 const lb=list.getBoundingClientRect();if(e.clientY<lb.top+24)list.scrollTop-=8;else if(e.clientY>lb.bottom-24)list.scrollTop+=8;
 const {i,rows}=dropIndex(list,e.clientY,d.id);d.to=i;placeLine(list,i,rows);
});
window.addEventListener('pointerup',e=>{
 const d=S.drag;S.drag=null;if(!d||!d.started)return;suppressClick=true;setTimeout(()=>{suppressClick=false;},0);
 const lb=frame.querySelector('#scene-list').getBoundingClientRect(),inside=e.clientX>lb.left-40&&e.clientX<lb.right+40;
 frame.querySelector('.drop-line')?.remove();d.ghost?.remove();
 if(!inside||d.to==null){const i=T.scenes.findIndex(s=>s.id===d.id);announce(`Cancelled; ${sceneById(d.id).name} is back at ${i+1}.`);S.status='Move cancelled.';render();return;}
 S.sceneId=d.id;S.insp='scene';moveTo(d.id,d.to);S.focusKey='scene:'+d.id;render();
});
function freezeDrag(){
 const fd=S.frozenDrag,list=frame.querySelector('#scene-list'),row=list.querySelector(`.scene-row[data-id="${fd.id}"]`);if(!row)return;
 const g=makeGhost(row);row.classList.add('drag-source');const {rows}=dropIndex(list,-1e9,fd.id);placeLine(list,fd.to,rows);
 const target=rows[fd.to]?.getBoundingClientRect(),fr=frame.getBoundingClientRect();if(target)g.style.top=(target.top-fr.top-22)+'px';
}

/* ---------- events ---------- */
frame.addEventListener('click',e=>{
 if(suppressClick)return;
 const t=e.target.closest('[data-act],[data-mi],.object-row[data-row]');
 if(S.chooser&&!e.target.closest('#chooser')&&!(t&&t.dataset.act==='choose')){S.chooser=null;if(!t){render();return;}}
 if(S.menu&&!e.target.closest('#ctx')){const same=t&&t.dataset.act==='more'&&t.dataset.id===S.menu.id;S.menu=null;if(!t||same){render();return;}}
 if(!t)return;
 if(t.dataset.mi!=null){const it=S.menu.items[+t.dataset.mi];S.menu=null;it.run();render();return;}
 const act=t.dataset.act,id=t.dataset.id;
 if(!act&&t.dataset.row){if(e.target.closest('input'))return;S.frozenDrag=null;if(t.dataset.row==='scene'){selectScene(t.dataset.id);}else selectAsset(t.dataset.id);S.focusKey=(t.dataset.row==='scene'?'scene:':'asset:')+t.dataset.id;render();return;}
 switch(act){
  case 'tab':S.tab=t.dataset.v;S.query='';S.renaming=null;S.frozenDrag=null;if(S.tab==='assets'){S.insp='asset';}else if(S.tab==='scenes')S.insp='scene';else if(S.tab==='bubbles')S.insp='bubble';else S.insp='view';break;
  case 'insp':S.insp=t.dataset.v;break;
  case 'filter':S.filter=t.dataset.v;break;
  case 'group':S.collapsed[t.dataset.v]=!S.collapsed[t.dataset.v];S.focusKey='';break;
  case 'more':{const b=t.getBoundingClientRect(),fr=frame.getBoundingClientRect();openMenu(t.dataset.type,id,b.left-fr.left,b.bottom-fr.top+4,'more:'+id);return;}
  case 'undo':doHistory('undo');return;
  case 'redo':doHistory('redo');return;
  case 'view':S.viewName=t.dataset.v;S.insp='view';break;
  case 'bubble':S.bubbleId=t.dataset.v;S.insp='bubble';break;
  case 'show-asset':S.tab='assets';S.filter='all';S.query='';selectAsset(id);S.settings=false;S.focusKey='asset:'+id;break;
  case 'jump':jump(t.dataset.key);break;
  case 'rename':startRename(t.dataset.type,id);return;
  case 'replace':replaceAsset(id);break;
  case 'reveal':{const a=assetById(id);S.status=`(Mockup) File Explorer would open at ${a.where.replace(/^(Linked from|In) /,'')}, with the file selected.`;break;}
  case 'remove':askRemove(id);break;
  case 'delete':askDelete([id]);break;
  case 'delete-all':askDelete(T.assets.filter(a=>!a.uses.length).map(a=>a.id));break;
  case 'add-files':addFiles();break;
  case 'find':findFile(id);break;
  case 'find-scene':findScene(id);break;
  case 'replace-scene':replaceScene(id);break;
  case 'replace-scene-go':{const s=sceneById(S.dialog.id);change(()=>{T.assets.push({id:'old-'+s.id+(++counter),group:'old',name:s.name+' scene files (before replace)',ext:'sog',size:s.file.size,where:s.file.where,uses:[],undoKeep:true});const x=sceneById(s.id);x.file={...x.file,name:x.file.name.replace(/(\.sog)?$/,'-new$1'),size:x.file.size*.8,where:'In the project folder'};x.missing=false;});S.dialog=null;S.status=`\u201c${s.name}\u201d now uses its new scene files. The old ones are under Assets \u203a Not used.`;break;}
  case 'confirm-delete-scene':deleteScene(S.dialog.id);break;
  case 'confirm-remove':removeAsset(S.dialog.id);break;
  case 'confirm-delete':deleteFiles(S.dialog.ids);break;
  case 'pick':S.dialog.run(S.dialog.files[+t.dataset.i]);break;
  case 'dlg-cancel':{const d=S.dialog;S.dialog=null;S.focusKey=d.id?(d.kind==='delete-scene'||d.kind==='replace-scene'?'scene:':'asset:')+d.id:'';break;}
  case 'settings':S.settings=true;S.focusKey='dlg-safe';break;
  case 'settings-close':S.settings=false;break;
  case 'choose':{if(S.chooser?.key===t.dataset.key){S.chooser=null;break;}const b=t.getBoundingClientRect(),w=(t.closest('.af-wrap')||t).getBoundingClientRect(),fr=frame.getBoundingClientRect();S.chooser={key:t.dataset.key,group:t.dataset.group,x:Math.min(b.right-fr.left-300,fr.width-310),y:w.bottom-fr.top+4,q:''};render();const el=frame.querySelector('#chooser');if(el){const r=el.getBoundingClientRect();if(r.bottom>fr.bottom-8)el.style.top=(b.top-fr.top-r.height-6)+'px';el.querySelector('.opt,[data-act=chooser-q]')?.focus();}return;}
  case 'choose-opt':choose(S.chooser.key,id);break;
  case 'chooser-add':{const c=S.chooser;S.chooser=null;S.dialog={kind:'pick',title:`Add a new ${G[c.group].kind.toLowerCase()} file`,files:pickFiles(c.group),run:([f,size])=>{const nid='a'+(++counter);T.assets.push({id:nid,group:c.group,name:f.replace(/\.[a-z0-9]+$/i,''),ext:f.split('.').pop(),size,where:'In the project folder',uses:[]});S.dialog=null;choose(c.key,nid);}};break;}
  case 'clear-field':clearField(t.dataset.key);break;
  default:return;
 }
 render();
});
frame.addEventListener('contextmenu',e=>{
 const row=e.target.closest('.object-row[data-row]');if(!row||S.renaming)return;e.preventDefault();
 const fr=frame.getBoundingClientRect();openMenu(row.dataset.row,row.dataset.id,e.clientX-fr.left,e.clientY-fr.top,(row.dataset.row==='scene'?'scene:':'asset:')+row.dataset.id);
});
frame.addEventListener('input',e=>{
 const t=e.target;
 if(t.classList.contains('rename-input')){S.renaming.value=t.value;S.renaming.error='';const err=t.parentElement.querySelector('.rename-error');err?.remove();return;}
 if(t.dataset.act==='query'){S.query=t.value;S.focusKey='query';render();const q=frame.querySelector('[data-act=query]');q.setSelectionRange(q.value.length,q.value.length);return;}
 if(t.dataset.act==='chooser-q'){S.chooser.q=t.value;render();const q=frame.querySelector('[data-act=chooser-q]');q.focus();q.setSelectionRange(q.value.length,q.value.length);return;}
});
frame.addEventListener('change',e=>{const t=e.target;if(t.dataset.act==='scene-name'&&t.value.trim()){const v=t.value.trim();change(()=>{sceneById(t.dataset.id).name=v;});S.status=`Renamed to \u201c${v}\u201d.`;render();}});
frame.addEventListener('keydown',e=>{
 const t=e.target;
 if(t.classList.contains('rename-input')){if(e.key==='Enter'){e.preventDefault();commitRename();}else if(e.key==='Escape'){e.preventDefault();cancelRename();}e.stopPropagation();return;}
 if(S.menu&&t.closest('#ctx')){
  const items=[...frame.querySelectorAll('#ctx button:not(:disabled)')],i=items.indexOf(t);
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();items[e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();}
  else if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();closeMenu();}
  return;
 }
 if(S.chooser&&t.closest('#chooser')){if(e.key==='Escape'){const k=S.chooser.key;S.chooser=null;S.focusKey='choose:'+k;render();}else if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();const items=[...frame.querySelectorAll('#chooser .opt,#chooser .act')],i=items.indexOf(t);items[(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();}return;}
 if((S.dialog||S.settings)&&e.key==='Escape'){const d=S.dialog;S.dialog=null;S.settings=false;S.focusKey=d?.id?(d.kind==='delete-scene'?'scene:':'asset:')+d.id:'';render();return;}
 const row=t.closest('.object-row[data-row]');
 if(!row||t.closest('.row-more')&&!['ContextMenu','F10'].includes(e.key))return;
 const type=row.dataset.row,id=row.dataset.id,rows=[...row.parentElement.querySelectorAll('.object-row[data-row]')],idx=rows.indexOf(row);
 if(e.altKey&&type==='scene'&&(e.key==='ArrowUp'||e.key==='ArrowDown')){e.preventDefault();if(S.query.trim())return;move(id,e.key==='ArrowUp'?-1:1);S.sceneId=id;render();return;}
 if(e.key==='ArrowDown'||e.key==='ArrowUp'||e.key==='Home'||e.key==='End'){e.preventDefault();const n=rows[e.key==='Home'?0:e.key==='End'?rows.length-1:Math.max(0,Math.min(rows.length-1,idx+(e.key==='ArrowDown'?1:-1)))];if(!n)return;if(type==='scene')selectScene(n.dataset.id);else selectAsset(n.dataset.id);S.focusKey=(type==='scene'?'scene:':'asset:')+n.dataset.id;render();return;}
 if(e.key==='F2'){e.preventDefault();startRename(type,id);return;}
 if(e.key==='Delete'){e.preventDefault();if(type==='scene')askDeleteScene(id);else{const a=assetById(id);if(a.uses.length)askRemove(id);else if(!a.undoKeep)askDelete([id]);}S.focusKey='dlg-safe';render();return;}
 if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();const b=row.querySelector('.row-more').getBoundingClientRect(),fr=frame.getBoundingClientRect();openMenu(type,id,b.left-fr.left,b.bottom-fr.top+4,(type==='scene'?'scene:':'asset:')+id);return;}
 if(e.ctrlKey&&e.key.toLowerCase()==='d'&&type==='scene'){e.preventDefault();duplicate(id);render();return;}
});
window.addEventListener('keydown',e=>{
 if(!(e.ctrlKey||e.metaKey)||e.target.closest('input'))return;
 const k=e.key.toLowerCase();if(k==='z'){e.preventDefault();doHistory('undo');}else if(k==='y'){e.preventDefault();doHistory('redo');}
});
// focus the dialog's safe button when a dialog opens
const observer=new MutationObserver(()=>{const d=frame.querySelector('.modal-shade [data-focus="dlg-safe"]');if(d&&!frame.querySelector('.modal-shade').contains(document.activeElement))d.focus();});
observer.observe(frame,{childList:true});

/* ---------- states from the bar ---------- */
function many(){
 const words=['Harbour','Quay','Net','Rope','Tide','Anchor','Lantern','Mast','Sail','Dock','Pier','Buoy','Crane','Chart','Compass','Hull','Keel','Bell','Oar','Gull'];
 const things=['detail','close-up','sketch','photo','scan','story','sound','plan','label','view'];
 const r=rnd(42);T.assets=[];let n=0;
 const plan=[['objects',40],['images',120],['sounds',40],['videos',10],['docs',30]];
 for(const [g,count] of plan)for(let i=0;i<count;i++){const name=`${words[Math.floor(r()*words.length)]} ${things[Math.floor(r()*things.length)]} ${i+1}`;const sc=T.scenes[Math.floor(r()*T.scenes.length)];const used=r()>.2;
  T.assets.push({id:'m'+(n++),group:g,name,ext:'',size:(g==='objects'?20:g==='videos'?40:g==='images'?1.5:3)*MB*(0.3+r()*2),where:r()>.5?'In the project folder':'Linked from D:\\Scans\\Archive',uses:used?[`bubble:${sc.id}:${sc.bubbles[0].id}`]:[],art:g==='images'?['dawn','hands','tide','logo','sketch','sky','loft'][i%7]:undefined});}
 S.collapsed={images:true};
}
function applyState(name){
 fresh();const st=name;
 const at=(fn)=>setTimeout(fn,0);
 switch(st){
  case 'scenes':S.status='Lighthouse Gallery: scene ready.';break;
  case 'scene-menu':render();at(()=>{const b=frame.querySelector('[data-act=more][data-id=s3]').getBoundingClientRect(),fr=frame.getBoundingClientRect();openMenu('scene','s3',b.left-fr.left,b.bottom-fr.top+4,'more:s3');});return;
  case 'scene-rename':S.sceneId='s2';S.renaming={type:'scene',id:'s2',value:'Fish Market Hall and Auction Floor',error:''};S.focusKey='rename';break;
  case 'scene-drag':S.sceneId='s6';S.frozenDrag={id:'s6',to:1};S.status='Dragging \u201cDry Dock at Low Tide\u201d: drop to place it second.';break;
  case 'scene-delete':S.sceneId='s1';S.dialog={kind:'delete-scene',id:'s1'};break;
  case 'assets':S.tab='assets';S.insp='asset';S.assetId='a1';break;
  case 'asset-menu':S.tab='assets';S.insp='asset';S.assetId='a1';render();at(()=>{const b=frame.querySelector('[data-act=more][data-id=a1]').getBoundingClientRect(),fr=frame.getBoundingClientRect();openMenu('asset','a1',b.left-fr.left,b.bottom-fr.top+4,'more:a1');});return;
  case 'asset-remove':S.tab='assets';S.insp='asset';S.assetId='a1';S.dialog={kind:'remove',id:'a1'};break;
  case 'missing':S.tab='assets';S.insp='asset';S.assetId='a7';S.filter='missing';break;
  case 'large':S.tab='assets';S.insp='asset';S.assetId='a3';document.getElementById('c-dest').value='github';break;
  case 'unused':S.tab='assets';S.insp='asset';S.assetId='a9';S.filter='unused';break;
  case 'delete-all':S.tab='assets';S.insp='asset';S.assetId='a9';S.filter='unused';S.dialog={kind:'delete',ids:T.assets.filter(a=>!a.uses.length).map(a=>a.id)};break;
  case 'replaced':S.tab='assets';doReplace('a1',['lighthouse-lens-cleaned.sog',31.2*MB]);break;
  case 'rename-collide':S.tab='assets';S.insp='asset';S.assetId='a9';S.renaming={type:'asset',id:'a9',value:'Harbour at dawn',error:'Another image is already called \u201cHarbour at dawn\u201d.'};S.focusKey='rename';break;
  case 'choose':S.tab='bubbles';S.sceneId='s3';S.bubbleId='b6';S.insp='bubble';render();at(()=>frame.querySelector('[data-act=choose]').click());return;
  case 'many':S.tab='assets';many();S.insp='asset';S.assetId='m3';break;
  case 'empty':T.scenes=[];T.assets=[];S.sceneId='';S.tab='assets';S.insp='asset';S.status='Create a scene to begin.';break;
 }
 render();
}
const stateSel=document.getElementById('c-state');
stateSel.addEventListener('change',()=>{applyState(stateSel.value);window.history.replaceState(null,'','#'+stateSel.value);});
document.getElementById('c-dest').addEventListener('change',()=>render());
document.getElementById('c-reset').addEventListener('click',()=>applyState(stateSel.value));
const initial=location.hash.slice(1);if([...stateSel.options].some(o=>o.value===initial))stateSel.value=initial;
applyState(stateSel.value);
