// The invented harbour walk of the asset manager's browser checks (issue #42): a tour, what the disk holds, and a
// stand-in desktop bridge that answers asset:facts, asset:add, asset:trash, asset:find and asset:reveal from it.
// Used by scripts/asset-manager-check.mjs and scripts/asset-field-check.mjs.
import {expect} from '@playwright/test';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';

export const MB=1e6;
export const LENS='imports/a1/lighthouse-lens.sog',LENS_NEW='imports/b2/lighthouse-lens-cleaned.sog',TELESCOPE='imports/a2/brass-telescope.sog',TIDE='imports/a3/tide-table-1902.png';
export const CREST='media/0b7c9a52-5f4e-4a43-9d7a-3c1f2b8e6d10.png',COVER='media/harbour-at-dawn.jpg',GULLS='imports/a4/gulls-and-rigging.mp3';
export const SKETCH='media/old-quay-sketch.jpg',ANCHOR='imports/a5/anchor-old-scan.sog';

export function tour(){
 const p=blankProject();
 p.title='Harbour Heritage Walk';
 const scenes=[['s1','Lighthouse Gallery'],['s2','Harbour Gate'],['s3','Harbour Master’s Office']];
 for(const [id,name] of scenes)p.scenes.push(newScene(id,name,`imports/scene-${id}/${id}.sog`));
 p.startScene='s1';
 const bubble=(scene,id,label,page)=>p.scenes.find(s=>s.id===scene).hotspots.push({id,label,position:[0,1,0],kind:'page',target:page,createdAt:1});
 const object=(id,title,ref)=>p.pages.push({id,title,html:'',blocks:[{type:'text',text:'The story.',url:''}],objectSog:ref});
 object('p1','The lens',LENS);object('p2','Light from the sea',LENS);object('p3','Lens on loan',LENS);object('p4','Brass telescope',TELESCOPE);
 p.pages.push({id:'p5',title:'Tide table',html:'',blocks:[{type:'image',text:'Tide table, 1902',url:TIDE}]});
 bubble('s1','b1','The lens','p1');bubble('s2','b2','Light from the sea','p2');bubble('s3','b3','Lens on loan','p3');bubble('s1','b4','Brass telescope','p4');bubble('s2','b5','Tide table','p5');
 p.scenes[2].audio={source:GULLS,loop:true,volume:.8};
 p.cover=COVER;p.branding={logo:CREST,favicon:CREST};
 p.assetNames={[CREST]:'Harbour crest',[TIDE]:'Tide table, 1902'};
 return ProjectSchema.parse(p);
}
// What the disk holds (the stand-in for asset:facts). Scene files (`scene: true`) are listed under Scene files, never as Not used.
export const disk={
 [LENS]:{bytes:38.4*MB,where:'linked',folder:'D:\\Scans\\Objects'},[TELESCOPE]:{bytes:148*MB,where:'linked',folder:'D:\\Scans\\Objects'},
 [TIDE]:{bytes:3.8*MB,where:'linked',folder:'D:\\Archive\\Tide tables',missing:true},[CREST]:{bytes:41e3,where:'project'},[COVER]:{bytes:2.4*MB,where:'project'},
 [GULLS]:{bytes:5.2*MB,where:'linked',folder:'D:\\Sounds'},[SKETCH]:{bytes:922e3,where:'project'},[ANCHOR]:{bytes:22*MB,where:'linked',folder:'D:\\Scans\\Old'},
 [LENS_NEW]:{bytes:31.2*MB,where:'linked',folder:'D:\\Scans\\Objects'},
 ...Object.fromEntries(['s1','s2','s3'].map(id=>[`imports/scene-${id}/${id}.sog`,{bytes:900*MB,where:'linked',folder:'D:\\Scans',scene:true}])),
};

/**
 * Installs the stand-in bridge in `page` before the editor loads. `extra` adds files to the disk (`only`: they are the disk). `window.__factsDelay`
 * (ms) makes asset:facts slow, as on a large project; `window.__factsFail` (a count) makes that many of the Assets tab's reads fail.
 */
export async function standIn(page,project=tour(),extra={},only=false){
 await page.addInitScript(({project,disk,later})=>{
  const hosting={assetBaseUrl:'./',sceneUrls:{}};
  window.__disk=disk;window.__factsDelay=0;window.__factsFail=0;window.__factsAsked=0;window.__publishTo='cloudflare';window.__trash=[];window.__reveal=[];window.__nextAdd=[];window.__many=0;window.__project=project;
  // As the desktop: every string of the tour (not the keys of assetNames) protects the file it names.
  const used=p=>JSON.stringify({...p,assetNames:undefined});
  const notUsed=p=>{
   const text=used(p),out=[];
   for(const [ref,file] of Object.entries(window.__disk))if(!file.scene&&!file.gone&&!later.includes(ref)&&!text.includes(ref))out.push({ref,unit:ref,bytes:file.bytes,missing:!!file.missing,where:file.where,folder:file.folder});
   for(let i=0;i<window.__many;i++)out.push({ref:`media/generated-${String(i).padStart(3,'0')}.png`,unit:`media/generated-${i}.png`,bytes:1e5+i,missing:false,where:'project'});
   return out;
  };
  const known={
   onImportQueue:()=>()=>{},getImportQueue:async()=>({revision:0,paused:false,activeId:null,jobs:[]}),onProgress:()=>()=>{},
   listRecentProjects:async()=>[],
   openProject:async()=>({project:window.__project,hosting,path:'C:\\Tours\\Harbour walk '+(++window.__opened),base:location.href}),
   getPublishStatus:async()=>({current:window.__publishTo,state:'in-sync',links:[]}),
   assetFacts:async(p,h,asked)=>{
    window.__factsAsked++;
    if(window.__factsDelay)await new Promise(resolve=>setTimeout(resolve,window.__factsDelay));
    // Only the Assets tab's read fails (the scene list asks for its own refs).
    if(!asked&&window.__factsFail>0){window.__factsFail--;throw Error('The disk did not answer.');}
    const text=used(p),refs={};
    for(const [ref,file] of Object.entries(window.__disk))if(text.includes(ref)&&!file.gone)refs[ref]={bytes:file.missing?null:file.bytes,missing:!!file.missing,where:file.where,folder:file.folder,...(file.levels?{levels:file.levels}:{}),...(file.largest?{largest:file.largest}:{})};
    return {refs,notUsed:notUsed(p)};
   },
   revealAsset:async ref=>{window.__reveal.push(ref);},
   importImageFile:async(file,named)=>{const ref='media/'+file.name.toLowerCase().replace(/[^a-z0-9.]+/g,'-');window.__disk[ref]={bytes:file.size,where:'project'};return named?{ref,name:file.name.replace(/\.[^.]+$/,'')}:ref;},
   trashAssets:async(p,h,refs,keep)=>{if(window.__addDelay)await new Promise(resolve=>setTimeout(resolve,window.__addDelay));window.__trash.push({refs,keep});const deleted=refs.filter(ref=>!keep.includes(ref));for(const ref of deleted)window.__disk[ref].gone=true;return {deleted,forgotten:deleted.filter(r=>r.startsWith('imports/')),kept:refs.filter(ref=>keep.includes(ref)),failed:[],bytes:deleted.filter(r=>r.startsWith('media/')).reduce((s,r)=>s+window.__disk[r].bytes,0)};},
   addAssets:async kinds=>{window.__addKinds=kinds;if(window.__addDelay)await new Promise(resolve=>setTimeout(resolve,window.__addDelay));const next=window.__nextAdd;window.__nextAdd=[];return next;},
   findAsset:async ref=>{window.__disk[ref].missing=false;window.__disk[ref].folder+=' (moved)';return {ref,same:false,fact:{bytes:window.__disk[ref].bytes,missing:false,where:'linked',folder:window.__disk[ref].folder}};},
  };
  window.__opened=0;
  window.studio=new Proxy(known,{get:(target,key)=>key in target?target[key]:typeof key==='string'&&/^on[A-Z]/.test(key)?()=>()=>{}:async()=>undefined});
 },{project,disk:only?extra:{...disk,...extra},later:[LENS_NEW]});
}
/** File › Open project, answered by the stand-in. */
export async function openTour(page){
  await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:'File',exact:true}).click();
  await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
  await expect(page.locator('.project-name')).toContainText('Saved project');
}
