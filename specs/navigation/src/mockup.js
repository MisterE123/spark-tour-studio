/* Mockup logic. ICONS is filled in by build.mjs from the viewer's own icon set. */
const ICONS=/*ICONS*/{};
const icon=(name,size=20)=>`<svg class="i" width="${size}" height="${size}" viewBox="0 -960 960 960" aria-hidden="true" focusable="false"><path d="${ICONS[name]||''}"/></svg>`;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* ---- invented tour ------------------------------------------------------ */
const TOUR='Saltmarsh Point walk',BRAND='Marram Coast Trust';
const NAMES=['Harbour square','Lighthouse stair','Boat shed','Old quay','Fish market','Signal tower','Net loft','Sea wall','Chandlery','Tide pool','Customs house','Rope walk','Lifeboat station and the old slipway beside it','Salt store','Pilot’s cottage','Breakwater','Shingle bank','Ferry landing','Smokehouse','Cooperage','Lantern room','Slipway','Dune path','Watch house','Marsh hide','Oyster beds','Sluice gate','Coal wharf','Ice house','Mast pond','Sail loft','Anchor yard','Capstan green','Herring row','Gull rock','Bell buoy','Causeway','Winch house','Kelp shore','Far beacon'];
const VIEWS=['Arrival','From the water','Under the arch','Rooftops','North side','The bell','Courtyard','Steps','Far end'];
const MODESETS=[['jumps','explore','fly'],['fly'],['jumps','fly'],['jumps'],['explore','fly'],['jumps','explore','fly']];
const VIEWCOUNT=[9,3,3,5,2,4];
const ORDER=['jumps','explore','fly'];
const MODE={jumps:{name:'Viewpoints',icon:'photo'},explore:{name:'Walk',icon:'directions_walk'},fly:{name:'Free fly',icon:'drone'}};
function sceneList(){
 return NAMES.slice(0,S.count).map((name,i)=>{
  let modes=MODESETS[i%MODESETS.length];
  if(S.modes==='all')modes=ORDER;else if(S.modes==='fly')modes=['fly'];else if(S.modes==='jumps')modes=['jumps'];
  const views=modes.includes('jumps')?VIEWS.slice(0,VIEWCOUNT[i%VIEWCOUNT.length]):[];
  const preview=S.previews==='all'||S.previews==='some'&&i%3!==1;
  return {i,name,modes:ORDER.filter(m=>modes.includes(m)),views,preview};
 });
}

/* ---- stand-in pictures: drawn here, no photographs ---------------------- */
function rng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function art(scene,view=0){
 const r=rng(scene*977+13),tone=(scene*3+scene%3)%4,h=[205,212,28,268][tone]+Math.floor(r()*14),pan=view*23%90-30,zoom=1+(view%4)*.12;
 const sky1=`hsl(${h},${[52,46,62,34][tone]}%,${[60,70,66,52][tone]}%)`,sky2=`hsl(${[195,48,42,330][tone]},${[60,70,85,45][tone]}%,${[86,88,82,78][tone]}%)`;
 const sea=`hsl(${200+r()*14},${[38,30,30,26][tone]}%,${[44,50,40,36][tone]}%)`,land=`hsl(${[96,84,40,110][tone]+r()*16},${22+r()*10}%,${[36,40,32,28][tone]}%)`,far=`hsl(${[215,205,18,255][tone]},22%,${[66,72,58,56][tone]}%)`;
 let shapes='';
 shapes+=`<circle cx="${40+r()*240}" cy="${26+r()*24}" r="${8+r()*6}" fill="hsl(48,95%,93%)" opacity=".92"/>`;
 let d='M-80 104';for(let x=-80;x<=400;x+=40)d+=` Q${x+20} ${80+r()*20} ${x+40} ${100+r()*5}`;
 shapes+=`<path d="${d} V120 H-80Z" fill="${far}"/><rect x="-80" y="103" width="480" height="90" fill="${sea}"/>`;
 for(let k=0;k<7;k++)shapes+=`<rect x="${-60+r()*420}" y="${110+r()*20}" width="${14+r()*36}" height="1.2" fill="#fff" opacity=".28"/>`;
 shapes+=`<path d="M-80 139 Q60 ${129+r()*6} 180 136 T400 ${132+r()*8} V200 H-80Z" fill="${land}"/>`;
 const n=5+Math.floor(r()*4);
 for(let k=0;k<n;k++){
  const w=15+r()*18,ht=13+r()*24,x=-34+k*(380/n)+r()*14,y=137-ht+r()*5,c=`hsl(${[32,18,205,46,350][Math.floor(r()*5)]},${18+r()*22}%,${58+r()*24}%)`;
  shapes+=`<rect x="${x}" y="${y}" width="${w}" height="${ht+10}" fill="${c}"/><path d="M${x-2} ${y} L${x+w/2} ${y-5-r()*6} L${x+w+2} ${y}Z" fill="hsl(${12+r()*14},${28+r()*14}%,${30+r()*12}%)"/><rect x="${x+3}" y="${y+5}" width="3" height="5" fill="#243" opacity=".55"/><rect x="${x+w-6}" y="${y+5}" width="3" height="5" fill="#243" opacity=".55"/>`;
 }
 if(r()>.35){const x=20+r()*270;shapes+=`<path d="M${x} 146 L${x+3} 92 H${x+10} L${x+13} 146Z" fill="#f4f1e8"/><rect x="${x+2.5}" y="86" width="8" height="6" fill="#39424a"/><path d="M${x+1.5} 86 L${x+6.5} 80 L${x+11.5} 86Z" fill="#b5483c"/>`;}
 for(let k=0;k<2;k++){const x=r()*300,y=114+r()*14;shapes+=`<path d="M${x} ${y} h14 l-3 4 h-8Z" fill="#3b3f46"/><path d="M${x+7} ${y} v-9 l5 7Z" fill="#fff" opacity=".85"/>`;}
 return `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="g${scene}_${view}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky1}"/><stop offset=".6" stop-color="${sky2}"/></linearGradient></defs><rect width="320" height="180" fill="url(#g${scene}_${view})"/><g transform="translate(${160+pan} 100) scale(${zoom}) translate(-160 -100)">${shapes}</g></svg>`;
}
const LOGO=`<svg class="brand-logo" viewBox="0 0 56 32" role="img" aria-label="${BRAND} logo"><rect width="56" height="32" rx="6" fill="#f4efe2"/><path d="M8 23 Q16 9 24 23 T40 23" fill="none" stroke="#2f5d62" stroke-width="3" stroke-linecap="round"/><circle cx="45" cy="11" r="4" fill="#d9822b"/></svg>`;

/* ---- state -------------------------------------------------------------- */
const S={count:3,scene:0,mode:'jumps',pref:'',view:0,atView:true,modes:'scene',previews:'all',appearance:'default',backdrop:'day',slow:true,vr:false,calm:false,opaque:false,arrival:false,
 pending:null,loading:null,error:false,problem:'',collision:{},lastView:{},filter:''};
const APPEARANCE={clear:{shade:0,logo:false,name:false},default:{shade:.26,logo:false,name:true},dark:{shade:.7,logo:true,name:true}};
const FRAMES=[
 {key:'desktop',title:'Desktop',w:1280,h:800},
 {key:'narrow',title:'Desktop, narrow window',w:820,h:640},
 {key:'portrait',title:'Phone, portrait',w:390,h:844,compact:true,safe:[47,0,34,0]},
 {key:'landscape',title:'Phone, landscape',w:844,h:390,compact:true,landscape:true,safe:[0,0,21,47]},
 {key:'small',title:'Small phone',w:320,h:568,compact:true,safe:[20,0,0,0]},
];
const UI={};for(const f of FRAMES)UI[f.key]={open:'',reel:false,help:false,captured:false,moving:false,down:false,guide:0,enter:'',toast:''};
const scenes=()=>sceneList(),cur=()=>scenes()[S.scene]||scenes()[0];
function glass(shade){const a=v=>Math.round(v*1000)/1000;return `--glass:rgba(0,0,0,${a(shade*.46)});--glass-strong:rgba(0,0,0,${a(shade)});--panel:rgba(0,0,0,${a(shade*.92)})`;}

/* ---- pieces ------------------------------------------------------------- */
function sceneCard(s,here){
 return `<li><button class="card${s.preview?'':' empty'}" data-act="scene" data-arg="${s.i}" data-fid="scene-${s.i}" ${here?'aria-current="true"':''} aria-label="${esc(s.name)}, scene ${s.i+1} of ${S.count}${here?', you are here':''}">
  <span class="pic">${s.preview?art(s.i,0):icon('image_arrow_up',34)}</span><span class="n">${s.i+1}</span>${here?'<span class="here">You are here</span>':''}
  <span class="scrim"><span class="name">${esc(s.name)}</span></span></button></li>`;
}
function scenePanel(f,u){
 const list=scenes(),q=S.filter.trim().toLowerCase(),shown=list.filter(s=>!q||s.name.toLowerCase().includes(q));
 const cols=f.compact?(f.landscape||f.w>=560?3:2):Math.min(3,list.length),inHeader=!f.compact||f.landscape;
 const ap=APPEARANCE[S.appearance];
 const filter=`<label class="scene-filter">${icon('search',16)}<input type="search" aria-label="Find a scene" placeholder="Find a scene" value="${esc(S.filter)}" data-fid="filter"></label>`;
 return `${f.compact?`<div class="shade${u.enter==='scenes'?' enter':''}" data-act="close"></div>`:''}
 <section class="scene-panel glass ${f.compact?'sheet':'pop'}${u.enter==='scenes'?' enter':''}" role="dialog" ${f.compact?'aria-modal="true"':''} aria-label="Scenes" style="--cols:${cols}">
  <header><div class="t"><small>${esc(ap.name?BRAND+' · '+TOUR:TOUR)}</small><h2>Scenes <span>${q?shown.length+' of '+list.length:list.length}</span></h2></div>
   ${list.length>12&&inHeader?filter:''}
   <button data-act="close" aria-label="Close scenes" data-fid="close-scenes">${icon('close',18)}</button></header>
  ${list.length>12&&!inHeader?`<div class="filter-row">${filter}</div>`:''}
  <ul class="scene-cards" role="list">${shown.map(s=>sceneCard(s,s.i===S.scene)).join('')||'<li class="none">No scene has that name.</li>'}</ul>
 </section>`;
}
function modeTabs(s){
 if(s.modes.length===1){const m=s.modes[0];return `<div class="mode-only" role="group" aria-label="Movement mode" data-guide="modes">${icon(MODE[m].icon)}<span class="t">${MODE[m].name}</span></div>`;}
 return `<div class="mode-tabs" role="group" aria-label="Movement mode" data-guide="modes">${s.modes.map(m=>{
  const pend=S.pending?.mode===m;
  return `<button data-act="mode" data-arg="${m}" data-fid="mode-${m}" aria-pressed="${S.mode===m}" ${pend?'aria-busy="true"':''} class="${pend?'pending':''}" title="${MODE[m].name}">${icon(MODE[m].icon,f_icon)}<span class="t">${MODE[m].name}</span>${pend?`<span class="bar"><span style="width:${Math.round(S.pending.fraction*100)}%"></span></span>`:''}</button>`;}).join('')}</div>`;
}
let f_icon=20;
function viewStepper(s,u){
 if(!s.views.length)return '';
 const at=S.atView?S.view:-1,many=s.views.length>1;
 return `<span class="dock-rule"></span><div class="view-stepper" role="group" aria-label="Views" data-guide="views">
  ${many?`<button class="step" data-act="step" data-arg="-1" data-fid="prev" aria-label="Previous view">${icon('chevron_left',18)}</button>`:''}
  <button class="which" data-act="reel" data-fid="which" aria-expanded="${u.reel}" aria-label="${at>=0?'View '+(at+1)+' of '+s.views.length+': '+esc(s.views[at])+'. ':''}${u.reel?'Hide':'Show'} all views">
   <span class="thumb">${at>=0?art(s.i,at):icon('photo',16)}</span><span class="nm">${at>=0?esc(s.views[at]):'Views'}</span>
   <span class="count"><small>${at>=0?(at+1)+' / '+s.views.length:s.views.length}</small></span><span class="lbl">Views</span>${icon('expand_less',16).replace('class="i"','class="i chev"')}</button>
  ${many?`<button class="step" data-act="step" data-arg="1" data-fid="next" aria-label="Next view">${icon('chevron_right',18)}</button>`:''}
 </div>`;
}
function reel(s,u){
 return `<div class="view-reel glass${u.enter==='reel'?' enter':''}" role="group" aria-label="All views">${s.views.map((name,i)=>`<button class="card" data-act="view" data-arg="${i}" data-fid="view-${i}" aria-pressed="${S.atView&&S.view===i}" aria-label="Go to view: ${esc(name)}"><span class="pic">${art(s.i,i)}</span><span class="scrim"><span class="name">${esc(name)}</span></span></button>`).join('')}</div>`;
}
const HINTS={
 jumps:(t)=>[['visibility','Look around','Drag','Drag the scene to look.'],['photo','Change your view','','Use the arrows beside the view’s name, or open Views to see them all.'],['chat_info','Open a story','',(t?'Tap':'Click')+' a bubble.']],
 explore:(t)=>[['visibility','Look around','Drag','Drag the scene to look.'],...(t?[]:[['center_focus_strong','Mouse look','Esc','Mouse look lets the mouse turn your view. Esc frees the cursor.']]),['directions_walk','Walk',t?'Movement pad':'W A S D / ↑ ← ↓ →',(t?'Tap':'Click')+' the ground to walk there.'],['swap_vert','Jump and crouch',t?'':'Space · Shift',t?'Use the two buttons on the right.':'Space or E jumps. Hold Shift or Q to crouch.'],...(t?[]:[['open_with','Pan','Right drag','Slide the view sideways or up and down.']]),['chat_info','Open a story','',(t?'Tap':'Click')+' a bubble.']],
 fly:(t)=>[['visibility','Look around','Drag','Drag the scene to look.'],...(t?[]:[['center_focus_strong','Mouse look','Esc','Mouse look lets the mouse turn your view. Esc frees the cursor.']]),['drone','Fly',t?'Movement pad':'W A S D / ↑ ← ↓ →','Let go to stop.'],['swap_vert','Up and down',t?'':'Space · Shift',t?'Use the two buttons on the right.':'Space or E rises. Shift or Q descends.'],...(t?[]:[['open_with','Pan','Right drag','Slide the view sideways or up and down.']]),['chat_info','Open a story','',(t?'Tap':'Click')+' a bubble.']],
};
function hints(touch){return `<ul class="hints">${HINTS[S.mode](touch).map(([ic,t,k,d])=>`<li>${icon(ic,20)}<strong>${t}${k?` <kbd>${k}</kbd>`:''}</strong><span>${d}</span></li>`).join('')}</ul>`;}
/* The guide keeps its seven steps (shared/onboarding.mjs, guideSteps). Only the sentences that name a control
   that moved are new; the others are today's text. */
const MOVE={jumps:['Choose a view','Use the arrows beside the view’s name below, or open Views to pick one, and glide there. Drag the scene to look around. Some views let you orbit a point or slide along a surface.'],fly:['Fly at your own pace','Use W A S D or the arrow keys to move. Space or E rises; Shift or Q descends. Right-drag pans. Release the keys to stop.'],explore:['Choose where to walk','Click the ground to walk there, or move with W A S D / arrow keys. Space or E jumps; Shift or Q crouches. Move the mouse to take over looking along a walking path.']};
function guideSteps(mode,t){
 const [mt,mb]=MOVE[mode];
 return [
  {t:'Make yourself at home',b:'There is no rush. Explore from saved views, open the floating stories, or choose another scene whenever you like.',g:'modes'},
  {t:t?'A touch is all it takes':'Looking around',b:t?'Drag an empty part of the scene to look around. Tap a bubble to open its story. Your finger stays in control.':mode==='jumps'?'Drag the scene as if holding a photograph to explore this view. In Walk or Free fly, Mouse look also lets the mouse turn your view continuously. Escape frees the cursor again.':'With the cursor free, drag the scene as if holding a photograph. Right-drag pans. For continuous mouse look, choose Mouse look at the bottom left. Press Escape at any time to free the cursor again.',g:'mouse'},
  {t:mt,b:t&&mode==='jumps'?'Drag the scene to explore this view. Use the view arrows, or tap Views to see them all. Some views let you orbit a point or slide along a surface.':t?(mode==='fly'?'Use the left pad to move and the up/down buttons to change height. Drag the scene to look. Lift your finger to stop.':'Tap the ground to walk there. The left pad also moves you; use Jump and Crouch on the right. Drag the scene to take over looking.'):mb,g:'modes'},
  {t:'Discover the stories',b:t?'Tap a floating bubble to open text, photographs or links. Swipe inside the story to scroll. Close it to return to the same place.':'Select a floating bubble to open text, photographs or links. Scroll inside the story to see everything. Close it to return to the same place.',g:'scene'},
  {t:'Find your next stop',b:t?'Tap the scene’s name at the top to see every scene, each with a picture. Views, at the bottom, lists this scene’s saved views. Home is under More.':'The scene’s name at the top left opens every scene in the tour, each with a picture. Views, at the bottom, lists this scene’s saved views. Home returns to the searchable overview.',g:'scenes'},
  {t:'Explore in a headset',b:'Choose Enter VR in a compatible headset browser. (The rest of this step is unchanged.)',g:'settings'},
  {t:'Make the tour comfortable',b:t?'Open More for Settings, display quality, audio, touch controls and Enter VR. Help there reopens this guide.':'Settings includes movement speed, display quality, audio and touch controls. Enter VR opens the same tour in a compatible headset. You can reopen this guide from Help (?) at the bottom left at any time.',g:'settings'},
 ];
}
let GUIDE=guideSteps('jumps',false);
function guide(f,u){GUIDE=guideSteps(S.mode,!!f.compact);const g=GUIDE[u.guide];return `<aside class="floating glass guide" role="region" aria-label="Tour guide"><header><small>${icon('help',16)} A little help · ${u.guide+1} of ${GUIDE.length}</small><button data-act="close" aria-label="Skip guide">${icon('close',16)}</button></header><h2>${g.t}</h2><p>${g.b}</p><div class="prog">${GUIDE.map((_,i)=>`<span class="${i<=u.guide?'on':''}"></span>`).join('')}</div><footer><button class="skip" data-act="close">Skip guide</button><span class="nav">${u.guide>0?`<button class="prev" data-act="guide-prev" aria-label="Previous guide step">${icon('chevron_left',18)}</button>`:''}<button class="next" data-act="guide-next">${u.guide===GUIDE.length-1?'Ready to explore':'Next'}${icon(u.guide===GUIDE.length-1?'check_circle':'chevron_right',18)}</button></span></footer></aside>`;}

function viewer(f){
 const u=UI[f.key],s=cur(),ap=APPEARANCE[S.appearance],list=scenes(),compact=!!f.compact,touch=compact;
 f_icon=compact?22:20;
 const target=S.loading!=null?list[S.loading]:s,one=list.length<2;
 const bars=!(compact&&u.open==='page');
 /* phone: the bottom row goes down when the visitor touches the scene and comes back from its handle (README 5.3) */
 const down=compact&&u.down&&u.open!=='guide';
 const guideTarget=u.open==='guide'?guideSteps(S.mode,compact)[u.guide].g:'';
 const hi=name=>guideTarget===name?' guide-highlight':'';
 const who=`${ap.logo?LOGO:icon('image_arrow_up',compact?20:22)}<span class="who"><small>${esc(ap.name?BRAND:TOUR)}</small><strong>${esc(target.name)}</strong></span>`;
 const sceneButton=one?`<div class="scene-button" data-guide="scenes">${who}</div>`
  :`<button class="scene-button${hi('scenes')}" data-act="scenes" data-fid="scenes" data-guide="scenes" aria-haspopup="dialog" aria-expanded="${u.open==='scenes'}" aria-label="Scenes. You are in ${esc(target.name)}, ${target.i+1} of ${list.length}">${who}${icon('expand_more',18).replace('class="i"','class="i chev"')}</button>`;
 const tools=compact?`<button class="more-button${hi('settings')}" data-guide="settings" data-act="more" data-fid="more" aria-label="More" aria-haspopup="dialog" aria-expanded="${u.open==='more'}">${icon('more_horiz',22)}</button>`
  :`<nav class="tour-tools glass${hi('settings')}" aria-label="Tour tools" data-guide="settings"><button data-act="home" aria-label="Home" title="Home">${icon('home')}</button><button data-act="settings" data-fid="settings" aria-label="Settings" title="Settings" aria-haspopup="dialog" aria-expanded="${u.open==='settings'}">${icon('settings')}</button>${S.vr?`<button class="label" data-act="vr">${icon('head_mounted_device')}Enter VR</button>`:''}</nav>`;
 let status='';
 if(S.loading==null){
  if(S.error)status=`<div class="status glass error" role="alert">${icon('error')}<span>Couldn’t open ${esc(s.name)}.</span><button data-act="retry">${icon('refresh',16)}Try again</button></div>`;
  else if(S.problem)status=`<div class="status glass" role="status">${icon('error')}<span>${esc(S.problem)}</span></div>`;
  else if(S.pending)status=`<div class="status glass" role="status">${icon('schedule')}<span>Getting ${MODE[S.pending.mode].name} ready · ${Math.round(S.pending.fraction*100)}%</span></div>`;
 }
 const showDock=S.loading==null&&!S.error;
 const hasStory=showDock&&S.atView&&S.view===1&&s.views.length>1;
 const caption=showDock&&S.atView&&s.views.length&&(compact||S.view===1)&&!(u.reel&&compact&&f.landscape)&&!(compact&&u.open==='guide')&&!down
  ?`<div class="view-caption glass">${compact?`<strong>${esc(s.views[S.view])}</strong>`:''}${S.view===1?(compact?' · ':'')+'A short line about this view, written by the author.':''}</div>`:'';
 const pads=compact&&showDock&&S.mode!=='jumps'&&!u.reel&&!u.open;
 const padHtml=pads?`<div class="touch-pad" data-pad aria-label="Touch movement pad"></div><div class="touch-actions">${S.mode==='explore'
   ?`<button data-act="noop" aria-label="Jump">${icon('arrow_upward',20)}Jump</button><button data-act="noop" aria-label="Crouch">${icon('arrow_downward',20)}Crouch</button>`
   :`<button data-act="noop" aria-label="Fly up">${icon('arrow_upward',20)}Up</button><button data-act="noop" aria-label="Fly down">${icon('arrow_downward',20)}Down</button>`}</div>`:'';
 const pm=S.pending?.mode,hm=pm||S.mode;
 const toggle=compact?`<button class="dock-toggle glass${pm?' pending':''}" data-act="dock" data-fid="dock" aria-controls="dock-${f.key}" aria-expanded="${!down}" aria-describedby="dock-now-${f.key}" ${pm?'aria-busy="true"':''} aria-label="Movement and views" title="Movement and views"><span class="when-up">${icon('expand_more',22)}</span><span class="when-down">${icon('expand_less',16)}${icon(MODE[hm].icon,22)}${pm?`<span class="bar"><span style="width:${Math.round(S.pending.fraction*100)}%"></span></span>`:''}</span><span class="sr" id="dock-now-${f.key}">${pm?'Getting '+MODE[pm].name+' ready':'Now: '+MODE[S.mode].name}</span></button>`:'';
 const arrival=compact&&S.arrival&&!down&&showDock&&!u.open?`<div class="mk-arrival">Note for the reader, not part of the design: first arrival. The row is up and stays up until the visitor’s first touch on the scene. Touch the scene to see it go down; the handle brings it back.</div>`:'';
 const cursor=!compact&&showDock?`<div class="cursor-controls glass${hi('mouse')}" role="group" aria-label="Pointer and help" data-guide="mouse">${S.mode!=='jumps'?`<button class="look" data-act="capture" data-fid="look" aria-label="Mouse look" title="Mouse look">${icon('center_focus_strong',18)}<span>Mouse look</span></button>`:''}<button class="help" data-act="help" data-fid="help" aria-label="Help" title="Help" aria-expanded="${u.help}">${icon('help',20)}</button></div>`:'';
 const helpCard=u.help&&showDock&&!compact?`<aside class="help-card glass${u.enter==='help'?' enter':''}" aria-label="Help"><header><h2>How to move · ${MODE[S.mode].name}</h2><button data-act="help" aria-label="Close help">${icon('close',16)}</button></header>${hints(false)}<button data-act="guide">${icon('help',18)}Show me around</button></aside>`:'';
 const more=u.open==='more'?`<div class="shade${u.enter==='more'?' enter':''}" data-act="close"></div><section class="more-sheet glass${u.enter==='more'?' enter':''}" role="dialog" aria-modal="true" aria-label="More"><header><div><small>${esc(ap.name?BRAND:'')}</small><strong>${esc(TOUR)}</strong></div><button data-act="close" data-fid="close-more" aria-label="Close">${icon('close',20)}</button></header><div class="more-list"><button data-act="home">${icon('home',22)}Home</button><button data-act="guide">${icon('help',22)}Help</button><button data-act="settings">${icon('settings',22)}Settings</button>${S.vr?`<button data-act="vr">${icon('head_mounted_device',22)}Enter VR</button>`:''}</div><footer>© ${esc(BRAND)} · made with the Studio</footer></section>`:'';
 const settings=u.open==='settings'?`${compact?'<div class="shade" data-act="close"></div>':''}<section class="floating glass settings" role="dialog" aria-label="Viewing settings"><header><h2>${icon('settings',18)} Viewing settings</h2><button data-act="close" aria-label="Close settings">${icon('close',16)}</button></header>
   <div class="gone">The Viewpoints / Walk / Free fly buttons that used to be repeated here are gone: they are always on screen now.</div>
   <div class="row"><span>Movement speed</span><span>1×</span></div><div class="row"><span>Mobile controls</span><span>Automatic</span></div><div class="row"><span>Display</span><span>unchanged</span></div><div class="row"><span>Audio</span><span>unchanged</span></div><div class="row"><span>Controls help</span><span>unchanged</span></div></section>`:'';
 const page=u.open==='page'?`<div class="page-shade" data-act="close"><section class="floating glass page" role="dialog" aria-label="Story" style="position:relative"><header><h2>The harbour bell</h2><button data-act="close" aria-label="Close content">${icon('close',16)}</button></header><div class="ph">${art(s.i,5)}</div><p>A bubble’s page, as it opens today. Nothing about it changes. On a phone the top and bottom rows are hidden while it is open; on desktop they stay behind the shade.</p></section></div>`:'';
 const loading=S.loading!=null?`<section class="loading" aria-label="Loading ${esc(target.name)}" aria-busy="true"><div class="cover">${target.preview?art(target.i,0):''}</div><div class="lcard glass"><div class="eyebrow">NEXT DESTINATION</div><h2>${esc(target.name)}</h2><p>Loading the scene…</p><div class="ltrack"><span></span></div></div></section>`:'';
 const cls=['viewer',compact?'compact':'',f.landscape?'landscape':'',down?'row-down':'',u.captured?'captured':'',u.moving?'moving':'',S.calm?'calm':'',S.opaque?'opaque':''].join(' ');
 const safe=f.safe||[0,0,0,0];
 return `<div class="${cls}" data-frame="${f.key}" style="${glass(ap.shade)};--sat:${safe[0]}px;--sar:${safe[1]}px;--sab:${safe[2]}px;--sal:${safe[3]}px">
  <div class="scene ${S.backdrop}" data-act="canvas">${art(s.i,S.atView?S.view:7)}</div>
  ${showDock&&S.loading==null?`<button class="bubble" data-act="page" aria-label="Open the story: The harbour bell">${icon('chat_info',22)}</button>`:''}
  ${loading}
  ${bars?`<header class="tour-top">${sceneButton}${tools}</header>`:''}
  ${status}
  ${hasStory&&!u.open?`<button class="story-open glass" data-act="story">${icon('chat_info',18)}About this view</button>`:''}
  ${u.open==='scenes'?scenePanel(f,u):''}
  ${bars&&showDock?`<div class="tour-bottom">${caption}${u.reel&&s.views.length&&!down?reel(s,u):''}<div class="dock-line"><nav id="dock-${f.key}" class="tour-dock glass${hi('modes')}" aria-label="Movement and views" ${down?'inert':''}>${modeTabs(s)}${viewStepper(s,u)}</nav>${toggle}</div></div>`:''}
  ${arrival}
  ${cursor}${helpCard}
  ${u.captured?`<div class="mouse-look-info glass" role="status">${icon('center_focus_strong',16)}Mouse look<kbd>Esc</kbd>to free the cursor</div>`:''}
  ${padHtml}${more}${settings}${page}
  ${u.open==='guide'?guide(f,u):''}
  ${u.toast?`<div class="toast" data-act="untoast">${esc(u.toast)}</div>`:''}
 </div>`;
}

/* ---- drawing the frames -------------------------------------------------- */
const stage=document.getElementById('stage');
function buildFrames(){
 const wrap=f=>`<section class="mk-wrap" data-wrap="${f.key}"><h2>${f.title} · ${f.w} × ${f.h} <small>${f.compact?'(the phone layout: also used for tablets, and for windows under 700 px wide or under 1100 × 600)':'(the desktop layout)'}</small></h2><div class="mk-frame ${f.compact?'phone':''} ${f.landscape?'landscape':f.compact?'portrait':''}" style="width:${f.w}px;height:${f.h}px"><div class="mk-slot" data-slot="${f.key}"></div>${f.compact&&f.safe&&(f.safe[0]>30||f.safe[3]>30)?'<div class="mk-notch"></div>':''}${f.compact&&f.safe&&f.safe[2]?'<div class="mk-homebar"></div>':''}</div></section>`;
 stage.innerHTML=wrap(FRAMES[0])+wrap(FRAMES[1])+`<div class="mk-row">${wrap(FRAMES[2])}${wrap(FRAMES[4])}</div>`+wrap(FRAMES[3]);
}
function render(focus){
 for(const f of FRAMES){
  const slot=stage.querySelector(`[data-slot="${f.key}"]`),u=UI[f.key];
  const scroll=[...slot.querySelectorAll('.scene-cards,.view-reel')].map(e=>[e.className,e.scrollTop,e.scrollLeft]);
  slot.innerHTML=viewer(f);u.enter='';
  for(const [c,t,l] of scroll){const e=slot.querySelector('.'+c.split(' ')[0]);if(e){e.scrollTop=t;e.scrollLeft=l;}}
 }
 const show=document.getElementById('c-frame').value;
 for(const w of stage.querySelectorAll('[data-wrap]'))w.hidden=show!=='all'&&w.dataset.wrap!==show;
 if(focus){const el=stage.querySelector(`[data-frame="${focus[0]}"] [data-fid="${focus[1]}"]`);if(el){el.focus({preventScroll:true});if(focus[2])el.scrollIntoView({block:'nearest',inline:'nearest'});}}
}
function showCurrent(key){
 const frame=stage.querySelector(`[data-frame="${key}"]`),card=frame?.querySelector('.scene-cards [aria-current=true]'),list=frame?.querySelector('.scene-cards');
 if(card&&list){list.scrollTop=Math.max(0,card.offsetTop-list.offsetTop-(list.clientHeight-card.offsetHeight)/2);card.focus({preventScroll:true});}
 const v=frame?.querySelector('.view-reel [aria-pressed=true]'),r=frame?.querySelector('.view-reel');
 if(v&&r)r.scrollLeft=Math.max(0,v.offsetLeft-r.offsetLeft-(r.clientWidth-v.offsetWidth)/2);
}

/* ---- behaviour ---------------------------------------------------------- */
let timers=[];
const later=(fn,ms)=>{const t=setTimeout(fn,ms);timers.push(t);return t;};
function closeAll(u){u.open='';u.help=false;}
/* Phone: put the bottom row down or bring it up without redrawing the frame, so the slide can play and the
   touch that caused it still reaches the scene, the bubble or the pad underneath. */
function setDown(key,down){
 const u=UI[key];if(u.down===down)return;u.down=down;
 const v=stage.querySelector(`[data-frame="${key}"]`);if(!v)return;
 v.classList.toggle('row-down',down);
 const nav=v.querySelector('.tour-dock');if(nav)nav.inert=down;
 const t=v.querySelector('.dock-toggle');if(t)t.setAttribute('aria-expanded',String(!down));
 if(down&&u.reel){u.reel=false;v.querySelector('.view-reel')?.remove();const w=v.querySelector('.view-stepper .which');if(w){w.setAttribute('aria-expanded','false');w.setAttribute('aria-label',w.getAttribute('aria-label').replace('Hide all','Show all'));}}
 if(down)v.querySelector('.mk-arrival')?.remove();
}
function goScene(i){
 for(const k in UI){UI[k].open='';UI[k].reel=false;UI[k].help=false;UI[k].captured=false;UI[k].down=false;}
 S.arrival=false;S.lastView[S.scene]=S.view;S.loading=i;S.error=false;S.problem='';S.pending=null;S.filter='';render();
 later(()=>{S.scene=i;S.loading=null;const s=cur();S.mode=S.pref&&s.modes.includes(S.pref)?S.pref:s.modes[0];S.view=0;S.atView=S.mode==='jumps'&&!!s.views.length;render();},1100);
}
function setMode(m,key){
 const s=cur();if(m===S.mode&&!S.pending)return;
 S.problem='';
 if(S.walkBroken&&m==='explore'){S.problem='Walk isn’t available in this scene.';render([key,'mode-'+m]);later(()=>{S.problem='';render();},6000);return;}
 const enter=()=>{S.pending=null;S.mode=m;S.pref=m;if(m==='jumps'){S.view=S.lastView[S.scene]??S.view;S.atView=!!s.views.length;}else{S.lastView[S.scene]=S.view;S.atView=false;for(const k in UI)UI[k].captured=false;}render([key,'mode-'+m]);};
 if(m!=='jumps'&&S.slow&&!S.collision[S.scene]){
  S.pending={mode:m,fraction:0};render([key,'mode-'+m]);
  const tick=()=>{if(!S.pending||S.pending.mode!==m)return;S.pending.fraction=Math.min(1,S.pending.fraction+.14);if(S.pending.fraction>=1){S.collision[S.scene]=true;enter();}else{render();later(tick,330);}};
  later(tick,330);return;
 }
 if(m==='jumps')S.pending=null;
 enter();
}
function goView(i,key,fid){const s=cur();if(!s.views.length)return;S.view=(i+s.views.length)%s.views.length;S.atView=true;render(fid?[key,fid,true]:undefined);showCurrentReel(key);}
function showCurrentReel(key){const frame=stage.querySelector(`[data-frame="${key}"]`),v=frame?.querySelector('.view-reel [aria-pressed=true]');if(v)v.scrollIntoView({block:'nearest',inline:'center',behavior:'instant'});}
const NOTES={home:'Home: back to the tour’s opening screen. That screen is not part of this design.',vr:'Enter VR: unchanged. The headset’s own menus are designed separately (#20, #21).',story:'“About this view” opens the view’s story panel. Unchanged.',noop:''};
stage.addEventListener('click',e=>{
 const frame=e.target.closest('[data-frame]');if(!frame)return;
 const key=frame.dataset.frame,u=UI[key],f=FRAMES.find(x=>x.key===key),el=e.target.closest('[data-act]');if(!el)return;
 const act=el.dataset.act,arg=el.dataset.arg;
 if(el.classList.contains('page-shade')&&e.target!==el)return;
 u.toast='';
 switch(act){
  case 'scenes':{const open=u.open!=='scenes';closeAll(u);u.open=open?'scenes':'';u.enter='scenes';S.filter='';render([key,'scenes']);if(open)showCurrent(key);break;}
  case 'scene':{const i=+arg;if(i===S.scene){u.open='';render([key,'scenes']);}else goScene(i);break;}
  case 'close':{const was=u.open;closeAll(u);render([key,was==='scenes'?'scenes':was==='more'||f.compact?'more':was==='settings'?'settings':'help']);break;}
  case 'mode':setMode(arg,key);break;
  case 'step':goView((S.atView?S.view:(+arg>0?-1:0))+ +arg,key,+arg>0?'next':'prev');break;
  case 'reel':u.reel=!u.reel;u.enter='reel';render([key,'which']);showCurrent(key);break;
  case 'view':goView(+arg,key,'view-'+arg);break;
  case 'help':u.help=!u.help;u.enter='help';render([key,'help']);break;
  case 'guide':closeAll(u);u.open='guide';u.guide=0;u.down=false;render();break;
  case 'dock':setDown(key,!u.down);break;
  case 'guide-prev':if(u.guide>0)u.guide--;render();break;
  case 'guide-next':if(u.guide>=GUIDE.length-1){u.open='';}else u.guide++;render();break;
  case 'more':closeAll(u);u.open='more';u.enter='more';render([key,'close-more']);break;
  case 'settings':closeAll(u);u.open='settings';render();break;
  case 'page':closeAll(u);u.reel=false;u.open='page';render();break;
  case 'capture':closeAll(u);u.captured=true;render();break;
  case 'canvas':if(u.captured){u.captured=false;render([key,'look']);}else if(u.open==='scenes'&&!f.compact){u.open='';render([key,'scenes']);}break;
  case 'retry':S.error=false;goScene(S.scene);break;
  case 'untoast':render();break;
  default:if(NOTES[act]){closeAll(u);u.toast=NOTES[act];render();}
 }
});
stage.addEventListener('input',e=>{if(e.target.matches('.scene-filter input')){const key=e.target.closest('[data-frame]').dataset.frame;S.filter=e.target.value;const pos=e.target.selectionStart;render([key,'filter']);const el=document.activeElement;if(el&&el.setSelectionRange)try{el.setSelectionRange(pos,pos);}catch{}}});
stage.addEventListener('keydown',e=>{
 const frame=e.target.closest('[data-frame]');if(!frame)return;const key=frame.dataset.frame,u=UI[key];
 if(e.key==='Escape'){if(u.captured){u.captured=false;render([key,'look']);}else if(u.open){const was=u.open;u.open='';render([key,was==='scenes'?'scenes':was==='more'?'more':'settings']);}else if(u.help){u.help=false;render([key,'help']);}else if(u.reel){u.reel=false;render([key,'which']);}e.preventDefault();return;}
 const card=e.target.closest('.scene-cards .card, .view-reel .card');
 if(card&&/^Arrow|^Home$|^End$/.test(e.key)){
  const cards=[...card.closest('.scene-cards, .view-reel').querySelectorAll('.card')],i=cards.indexOf(card),row=card.closest('.view-reel')?1:(getComputedStyle(card.closest('.scene-cards')).gridTemplateColumns.split(' ').length);
  const j={ArrowRight:i+1,ArrowLeft:i-1,ArrowDown:i+row,ArrowUp:i-row,Home:0,End:cards.length-1}[e.key];
  if(j!=null&&cards[j]){cards[j].focus();cards[j].scrollIntoView({block:'nearest',inline:'nearest'});}e.preventDefault();
 }
});
/* Phone: a touch that starts on the scene, a bubble, the pad or a pad button puts the bottom row down
   (README 5.3). Not while the guide is open, and not while a control in the row has keyboard focus.
   The mockup takes every pointer in a phone frame as a touch; the viewer counts only pointerType touch and pen. */
stage.addEventListener('pointerdown',e=>{
 const v=e.target.closest('.viewer');if(!v)return;
 const pad=e.target.closest('[data-pad]');
 if(pad){v.classList.add('moving');const up=()=>{removeEventListener('pointerup',up);v.classList.remove('moving');};addEventListener('pointerup',up);}
 if(!v.classList.contains('compact')||!e.target.closest('.scene,.bubble,[data-pad],.touch-actions'))return;
 const key=v.dataset.frame;if(UI[key].open==='guide')return;
 const a=document.activeElement;if(a&&v.contains(a)&&a.closest('.dock-line')&&a.matches(':focus-visible'))return;
 setDown(key,true);
});

/* ---- the mockup bar ------------------------------------------------------ */
const $=id=>document.getElementById(id);
function reset(){for(const t of timers)clearTimeout(t);timers=[];for(const k in UI)Object.assign(UI[k],{open:'',reel:false,help:false,captured:false,moving:false,down:false,guide:0,enter:'',toast:''});Object.assign(S,{pending:null,loading:null,error:false,problem:'',walkBroken:false,filter:'',arrival:false});}
function applyState(name){
 reset();const s=cur(),compactKeys=FRAMES.filter(f=>f.compact).map(f=>f.key),deskKeys=FRAMES.filter(f=>!f.compact).map(f=>f.key);
 const each=(keys,fn)=>keys.forEach(k=>fn(UI[k]));
 const want=m=>{if(s.modes.includes(m)){S.mode=m;S.atView=m==='jumps'&&!!s.views.length;}};
 switch(name){
  case 'scenes':each(Object.keys(UI),u=>u.open='scenes');break;
  case 'views':want('jumps');each(Object.keys(UI),u=>u.reel=true);break;
  case 'walk':want('explore');S.collision[S.scene]=true;break;
  case 'fly':want('fly');S.collision[S.scene]=true;break;
  case 'waiting':case 'waiting-down':{const m=s.modes.find(x=>x!=='jumps'&&x!==S.mode)||s.modes.find(x=>x!=='jumps');if(m){if(s.modes.includes('jumps'))want('jumps');S.pending={mode:m==='explore'&&s.modes.includes('fly')?'fly':m,fraction:.42};}if(name==='waiting-down')each(compactKeys,u=>u.down=true);break;}
  case 'arrival':S.arrival=true;break;
  case 'down':want(s.modes.includes('explore')?'explore':s.modes.includes('fly')?'fly':'jumps');S.collision[S.scene]=true;each(compactKeys,u=>u.down=true);break;
  case 'unavailable':want('jumps');S.walkBroken=true;S.problem='Walk isn’t available in this scene.';break;
  case 'loading':S.loading=(S.scene+1)%S.count;break;
  case 'error':S.error=true;break;
  case 'help':each(deskKeys,u=>u.help=true);each(compactKeys,u=>u.open='more');break;
  case 'guide':each(Object.keys(UI),u=>{u.open='guide';u.guide=4;});break;
  case 'settings':each(Object.keys(UI),u=>u.open='settings');break;
  case 'page':each(Object.keys(UI),u=>u.open='page');break;
  case 'moving':want(s.modes.includes('explore')?'explore':'fly');S.collision[S.scene]=true;each(deskKeys,u=>u.captured=S.mode!=='jumps');each(compactKeys,u=>{u.moving=S.mode!=='jumps';u.down=true;});break;
  case 'more':each(compactKeys,u=>u.open='more');break;
 }
 render();for(const k in UI)showCurrent(k);
}
function readBar(){
 S.count=+$('c-count').value;if(S.scene>=S.count)S.scene=0;
 S.modes=$('c-modes').value;S.previews=$('c-previews').value;S.appearance=$('c-appearance').value;S.backdrop=$('c-backdrop').value;
 S.slow=$('c-slow').checked;S.vr=$('c-vr').checked;S.calm=$('c-calm').checked;S.opaque=$('c-opaque').checked;
 const s=cur();if(!s.modes.includes(S.mode)){S.mode=s.modes[0];}S.atView=S.mode==='jumps'&&!!s.views.length;if(S.view>=s.views.length)S.view=0;
}
for(const id of ['c-count','c-modes','c-previews','c-appearance','c-backdrop','c-slow','c-vr','c-calm','c-opaque'])$(id).addEventListener('change',()=>{readBar();applyState($('c-state').value);});
$('c-state').addEventListener('change',()=>applyState($('c-state').value));
$('c-frame').addEventListener('change',()=>render());
$('c-reset').addEventListener('click',()=>{S.scene=0;S.mode='jumps';S.pref='';S.view=0;S.collision={};S.lastView={};$('c-state').value='normal';readBar();applyState('normal');});
/* for the screenshot script: window.mockup.set({state:'scenes',count:24,...}) */
window.mockup={set(o){for(const [k,v] of Object.entries(o)){const el=$('c-'+k);if(!el)continue;if(el.type==='checkbox')el.checked=!!v;else el.value=String(v);}S.scene=o.scene??0;S.mode='jumps';S.pref='';S.view=o.view??0;S.collision={};S.lastView={};readBar();applyState($('c-state').value);},S,UI,FRAMES};
buildFrames();readBar();applyState('normal');
