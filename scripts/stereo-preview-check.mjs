// Editor in a browser with a stand-in desktop bridge (no Electron): the 3D preview for VR of issue #21
// (specs/vr-home README section 6, plan T12). An invented scene of two coloured walls, a red one 2 m in front of the
// starting view and a blue one 12 m away. Arriving at the starting view takes its thumbnail and then its stereo
// preview: a 1280 × 360 JPEG in media/ whose near wall sits on the card's surface (the same place in both halves)
// and whose far wall is further right in the right half; the editor's camera is put back exactly. A view of empty
// space gets no preview and says so; another view of the scene gets a pair of its own; Custom image captures nothing; a chosen 3840 × 1080 pair is saved at
// 1280 × 360, a 1920 × 1080 picture is refused with the sentence, ✕ removes the field and Undo brings it back.
// Pairs captured by the first build (media/stereo-capture-<id>.jpg, a base fitted to the view): a scene that opens in Free
// fly (where the view is left behind) has its old pair captured again once it is drawn, as media/stereo-capture-eyes-<id>.jpg
// with a visitor's own, smaller depth, with "Making the 3D preview…" meanwhile and no Undo step; an old view pair is captured
// again when the view is shown, even when the author went to it while its scene was still opening; a chosen pair of another
// scene is untouched. Refresh starting screenshot shows "Taking the starting screenshot…" from the click, then "Making the 3D preview…".
// Issue #50: the same two walls in a scene shown small (scene VR scale 0.5 × starting view 0.5 = 0.25, so the visitor is
// four times as large and the visitor's metre is 4 world units) are captured with the cameras 0.063 / 0.25 = 0.252 m apart
// (here held by the comfort ceiling), not 0.063 × 0.25: the far wall is about twice as deep as at VR scale 1, not a quarter.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/stereo-preview-check.mjs   (on Linux without a display: xvfb-run -a)
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {assetText} from '../src/asset-text.ts';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {isCapturedPreview,isOutdatedCapture,stereoBase,visitorMetre,disparity,STEREO_SIZE,STEREO_BUDGET} from '../shared/stereo-preview.mjs';

const stamp=Date.now(),out=path.resolve('test-output','stereo-preview-'+stamp),projectRoot=path.join(out,'project');
await fs.mkdir(path.join(projectRoot,'media'),{recursive:true});
const t=assetText.field.stereo;

// Two walls of splats facing the starting view at [0, 1.7, 3], which looks along −z.
async function walls(){
 const {readFile,createChunkDataPool,writeSource,WorkerQueue,MemoryFileSystem,MemoryReadFileSystem,logger}=await import('@playcanvas/splat-transform');
 WorkerQueue.maxWorkers=0;logger.setRenderer({handle(){}});
 const rows=[],C0=.28209479177387814,dc=v=>(v-.5)/C0;
 const wall=(x0,x1,y0,y1,z,step,[r,g,b])=>{for(let x=x0;x<=x1+1e-9;x+=step)for(let y=y0;y<=y1+1e-9;y+=step)rows.push([x,y,z,dc(r),dc(g),dc(b),6,Math.log(step*1.2),Math.log(step*1.2),Math.log(.005),1,0,0,0]);};
 // At most 256 splats in all: the editor's pick proxy then reads every one (src/rendering/radix/surface-proxy.ts).
 wall(-1.65,-.45,.95,2.45,1,.15,[1,0,0]);    // red, 2 m away, left of the middle: 9 × 11
 wall(1,5.8,-3.4,6.2,-9,.6,[0,0,1]);         // blue, 12 m away, right of the middle: 9 × 17
 if(rows.length>256)throw Error(rows.length+' splats');
 const fields=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
 const header=Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${rows.length}\n${fields.map(f=>'property float '+f).join('\n')}\nend_header\n`);
 const data=Buffer.alloc(rows.length*fields.length*4);rows.flat().forEach((v,i)=>data.writeFloatLE(v,i*4));
 const readFs=new MemoryReadFileSystem();readFs.set('walls.ply',new Uint8Array(Buffer.concat([header,data])));
 const source=(await readFile({filename:'walls.ply',inputFormat:'ply',fileSystem:readFs}))[0],bundle=new MemoryFileSystem();
 await writeSource({filename:'walls.sog',source,pool:createChunkDataPool(),outputFormat:'sog-bundle',options:{iterations:2}},bundle);
 return [...bundle.results.values()][0];
}
await fs.writeFile(path.join(projectRoot,'walls.sog'),await walls());

const p=blankProject();p.title='Stereo walls';
const near=newScene('near','Two walls','walls.sog'),empty=newScene('empty','Open sky','walls.sog'),flat=newScene('flat','Flat card','walls.sog'),small=newScene('small','Shown small','walls.sog');
for(const s of [near,empty,flat,small]){s.thumbnailMode='starting-view';s.background={type:'solid',color:'#000000'};}
empty.viewpoints[0].rotation=[0,Math.PI,0];   // looks away from both walls
// A second view of the two walls, a little to the left: it gets a stereo preview of its own (issue #21 follow-up C).
near.viewpoints.push({id:'side',name:'Side view',position:[-.3,1.7,3],rotation:[0,.05,0]});
flat.thumbnailMode='custom';flat.thumbnail='media/flat.png';
// Issue #50: shown small, the scene's VR scale times its starting view's is 0.25.
small.vrScale=.5;small.viewpoints[0].vrScale=.5;
p.scenes=[near,empty,flat,small];p.startScene='near';
const project=ProjectSchema.parse(p);

const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port,base=origin+'/test-output/'+path.basename(out)+'/project/';
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await (await browser.newContext({viewport:{width:1280,height:800}})).newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>void dialog.accept());
 // asset:preview-save as the desktop does it: a JPEG data address becomes a new file in media/.
 const saved=[];
 await page.exposeFunction('__savePreview',async(data,captured)=>{
  const match=/^data:image\/jpeg;base64,(.+)$/.exec(data);if(!match)throw Error('Studio could not save the 3D preview.');
  const ref=`media/stereo-${captured?'capture-eyes-':''}${String(saved.length).padStart(8,'0')}-0000-4000-8000-000000000000.jpg`;
  await fs.writeFile(path.join(projectRoot,ref),Buffer.from(match[1],'base64'));saved.push({ref,captured});return {ref};
 });
 await page.exposeFunction('__writeFile',async(ref,data)=>{await fs.writeFile(path.join(projectRoot,ref),Buffer.from(data.split(',')[1],'base64'));});
 await page.addInitScript(({project,base})=>{
  const hosting={assetBaseUrl:'./',sceneUrls:{}};
  window.__pictures=[];
  const known={
   onImportQueue:()=>()=>{},getImportQueue:async()=>({revision:0,paused:false,activeId:null,jobs:[]}),onProgress:()=>()=>{},listRecentProjects:async()=>[],
   openProject:async()=>({project,hosting,path:'C:\\Tours\\Stereo walls',base}),
   getPublishStatus:async()=>({current:'local',state:'in-sync',links:[]}),
   assetFacts:async()=>({refs:{},notUsed:window.__pictures.map(ref=>({ref,unit:ref,bytes:1e5,missing:false,where:'project'}))}),
   savePreview:(data,captured)=>window.__savePreview(data,captured),
  };
  window.studio=new Proxy(known,{get:(target,key)=>key in target?target[key]:typeof key==='string'&&/^on[A-Z]/.test(key)?()=>()=>{}:async()=>undefined});
 },{project,base});
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl&diagnostics=1');
 await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:'File',exact:true}).click();
 await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 await expect(page.locator('.project-name')).toContainText('Saved project');
 const tour=()=>page.evaluate(()=>structuredClone(window.__studioCloseState().project));
 const sceneOf=async id=>(await tour()).scenes.find(s=>s.id===id);
 const inspector=page.locator('aside.inspector'),field=inspector.locator('.stereo-preview-field'),status=field.locator('.stereo-preview-status');
 const openThumbnail=async()=>{const details=inspector.locator('details').filter({has:page.locator('summary',{hasText:'Scene thumbnail'})});if(!await details.evaluate(d=>d.open))await details.locator('summary').click();};

 // 1. Arriving at the starting view: the thumbnail, then the stereo preview.
 await expect.poll(async()=>(await sceneOf('near')).stereoThumbnail||'',{timeout:120000}).toMatch(/^media\/stereo-capture-/);
 const captured=(await sceneOf('near')).stereoThumbnail;
 assert.ok(isCapturedPreview(captured));
 assert.ok((await sceneOf('near')).viewpoints[0].thumbnail?.startsWith('data:image/jpeg'),'the flat thumbnail was taken too');
 await openThumbnail();
 await expect(status).toHaveText(t.captured);
 const bytes=await fs.readFile(path.join(projectRoot,captured));
 assert.ok(bytes.length<300e3,`${bytes.length} bytes`);
 assert.deepEqual([...bytes.subarray(0,3)],[0xff,0xd8,0xff],'a JPEG');
 // Where each wall is in each half: the mean column of its red or blue pixels.
 const measure=ref=>page.evaluate(async url=>{
  const image=new Image();image.src=url;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const c=canvas.getContext('2d');c.drawImage(image,0,0);
  const {data,width,height}=c.getImageData(0,0,canvas.width,canvas.height),half=width/2,sums={};
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,r=data[i],b=data[i+2],g=data[i+1];const colour=r>120&&r>2*b&&r>2*g?'red':b>120&&b>2*r&&b>2*g?'blue':'';if(!colour)continue;const key=colour+(x<half?'L':'R'),s=sums[key]??={x:0,n:0};s.x+=x<half?x:x-half;s.n++;}
  return {width,height,centre:Object.fromEntries(Object.entries(sums).map(([k,s])=>[k,{x:s.x/s.n,n:s.n}]))};
 },base+ref);
 const pair=await measure(captured);
 console.log('captured pair',JSON.stringify(pair));
 assert.deepEqual([pair.width,pair.height],[1280,360]);
 for(const key of ['redL','redR','blueL','blueR'])assert.ok(pair.centre[key]?.n>50,key+' is in the picture');
 // A true pair, not swapped: the nearest thing (the red wall, 2 m) on the card's surface, the far wall (12 m) further
 // right in the right eye's half, i.e. behind the surface, by what T10's maths gives for the base Studio measured.
 const measured=await page.evaluate(()=>window.tourRuntime.stereoMeasure);
 console.log('measured',JSON.stringify(measured));
 assert.ok(Math.abs(measured.near-2)<.15,`near ${measured.near}`);assert.ok(measured.far===Infinity||Math.abs(measured.far-12)<.5,`far ${measured.far}: the far wall, or infinite when too few rays hit`);
 assert.ok(Math.abs(measured.base-stereoBase({near:measured.near,far:measured.far,hfov:measured.hfov}))<1e-9,'the base is T10\'s');
 const eyeWidth=STEREO_SIZE.width/2,expected=z=>disparity(z,{base:measured.base,near:measured.near,hfov:measured.hfov})*eyeWidth;
 const nearShift=pair.centre.redR.x-pair.centre.redL.x,farShift=pair.centre.blueR.x-pair.centre.blueL.x;
 console.log(`disparity: near ${nearShift.toFixed(2)} px (expected ${expected(2).toFixed(2)}), far ${farShift.toFixed(2)} px (expected ${expected(12).toFixed(2)})`);
 assert.ok(Math.abs(nearShift-expected(2))<=3,`the near wall sits on the surface: ${nearShift.toFixed(2)} px`);
 assert.ok(farShift>=5&&farShift<=24,`the far wall is behind it: ${farShift.toFixed(2)} px`);
 assert.ok(Math.abs(farShift-expected(12))<=3,`the far wall's parallax is the base's: ${farShift.toFixed(2)} px, expected ${expected(12).toFixed(2)}`);
 assert.ok(farShift-nearShift>=5,'farther things shift right in the right eye (not swapped)');
 // Each half is one eye's picture at 16:9, not the side-by-side squeezed: the walls appear once per half, at the same height.
 assert.ok(pair.centre.redL.x<eyeWidth/2&&pair.centre.blueL.x>eyeWidth/2,'left of the middle in each half, as in the view');
 await page.screenshot({path:path.join(out,'captured.png')});

 // 2. The editor's camera is where it was, and the first eye's frame is what the capture costs on this machine.
 const camera=await page.evaluate(async()=>{
  const rt=window.tourRuntime,c=rt.camera,before=[...c.matrixWorld.elements,...c.projectionMatrix.elements,c.view?.enabled?1:0];
  const t0=performance.now(),capture=rt.stereoThumbnail(),firstEye=performance.now()-t0;const result=await capture;
  const after=[...c.matrixWorld.elements,...c.projectionMatrix.elements,c.view?.enabled?1:0];
  return {difference:Math.max(...before.map((v,i)=>Math.abs(v-after[i]))),firstEye,made:typeof result==='string'&&result.startsWith('data:image/jpeg')};
 });
 console.log('camera',JSON.stringify(camera));
 assert.ok(camera.made,'a capture on demand makes a picture');
 assert.ok(camera.difference<=1e-6,`the camera is put back: ${camera.difference}`);

 // 2b. Another view of the scene: its own stereo preview, captured with its picture, kept on the view.
 await page.evaluate(()=>window.tourRuntime.jump('side'));
 await expect.poll(async()=>(await sceneOf('near')).viewpoints.find(v=>v.id==='side').stereoThumbnail||'',{timeout:120000}).toMatch(/^media\/stereo-capture-eyes-/);
 const sideRef=(await sceneOf('near')).viewpoints.find(v=>v.id==='side').stereoThumbnail,sidePair=await measure(sideRef);
 assert.notEqual(sideRef,(await sceneOf('near')).stereoThumbnail,'a file of its own');
 assert.equal((await sceneOf('near')).stereoThumbnail,captured,'the scene\'s preview is unchanged');
 assert.deepEqual([sidePair.width,sidePair.height],[1280,360]);
 assert.ok(sidePair.centre.redL?.n>50&&sidePair.centre.blueR?.n>50,'the walls are in it');
 console.log('side view pair',JSON.stringify(sidePair.centre),JSON.stringify(await page.evaluate(()=>window.tourRuntime.stereoMeasure)));
 assert.ok(Math.abs(sidePair.centre.redR.x-sidePair.centre.redL.x)<=3&&sidePair.centre.blueR.x-sidePair.centre.blueL.x>=3,'near wall on the window, far wall behind it');

 // 3. A view of empty space: no preview, and the status says why.
 await page.getByRole('listbox',{name:'Scenes',exact:true}).getByRole('option',{name:/^2\. Open sky/}).click();
 await expect.poll(async()=>(await sceneOf('empty')).viewpoints[0].thumbnail||'',{timeout:120000}).toMatch(/^data:image/);
 await openThumbnail();
 await expect(status).toHaveText(t.noDepth,{timeout:30000});
 assert.equal((await sceneOf('empty')).stereoThumbnail,undefined);

 // 3b. Issue #50: a scene shown small (effective VR scale 0.25): the visitor's metre is 4 world units, so the cameras are
 // 0.063 × 4 = 0.252 m apart, held here by the comfort ceiling, and the far wall is deeper than at VR scale 1.
 await page.getByRole('listbox',{name:'Scenes',exact:true}).getByRole('option',{name:/^4\. Shown small/}).click();
 await expect.poll(async()=>(await sceneOf('small')).stereoThumbnail||'',{timeout:120000}).toMatch(/^media\/stereo-capture-/);
 const smallMeasured=await page.evaluate(()=>window.tourRuntime.stereoMeasure),smallPair=await measure((await sceneOf('small')).stereoThumbnail);
 console.log('VR scale 0.25',JSON.stringify(smallMeasured),JSON.stringify(smallPair.centre));
 assert.ok(Math.abs(smallMeasured.unit-4)<1e-9,`the visitor's metre at VR scale 0.25 is 4 world units, not ${smallMeasured.unit}`);
 assert.equal(smallMeasured.unit,visitorMetre(.25));
 assert.ok(Math.abs(smallMeasured.base-stereoBase({near:smallMeasured.near,far:smallMeasured.far,hfov:smallMeasured.hfov,unit:4}))<1e-9,'the base is one pair of the visitor\'s eyes, under the ceiling');
 assert.ok(smallMeasured.base>1.8*measured.base,`a larger base than at VR scale 1: ${smallMeasured.base} m against ${measured.base} m`);
 const smallNear=smallPair.centre.redR.x-smallPair.centre.redL.x,smallFar=smallPair.centre.blueR.x-smallPair.centre.blueL.x;
 const smallExpected=disparity(12,{base:smallMeasured.base,near:smallMeasured.near,hfov:smallMeasured.hfov})*eyeWidth;
 console.log(`VR scale 0.25 disparity: near ${smallNear.toFixed(2)} px, far ${smallFar.toFixed(2)} px (expected ${smallExpected.toFixed(2)}; ${farShift.toFixed(2)} px at VR scale 1)`);
 assert.ok(Math.abs(smallNear)<=3,'the near wall on the window');
 assert.ok(Math.abs(smallFar-smallExpected)<=3,`the far wall's parallax is the base's: ${smallFar.toFixed(2)} px`);
 assert.ok(smallFar>1.5*farShift,`the far wall is deeper than at VR scale 1: ${smallFar.toFixed(2)} px against ${farShift.toFixed(2)} px`);

 // 4. Custom image as the thumbnail source: nothing is captured.
 const before=saved.length;
 await page.getByRole('listbox',{name:'Scenes',exact:true}).getByRole('option',{name:/^3\. Flat card/}).click();
 await expect.poll(async()=>(await page.evaluate(()=>window.tourRuntime.active?.id)),{timeout:60000}).toBe('flat');
 await page.waitForTimeout(4000);
 assert.equal(saved.length,before,'nothing saved');
 assert.equal((await sceneOf('flat')).stereoThumbnail,undefined);
 await openThumbnail();
 await expect(status).toHaveText(t.none);

 // 5. A chosen pair: 3840 × 1080 is cropped and saved at 1280 × 360; 1920 × 1080 is refused; ✕ clears; Undo restores.
 await page.evaluate(async()=>{
  const draw=async(ref,width,height)=>{const c=document.createElement('canvas');c.width=width;c.height=height;const x=c.getContext('2d');x.fillStyle='#d01010';x.fillRect(0,0,width/2,height);x.fillStyle='#1010d0';x.fillRect(width/2,0,width/2,height);await window.__writeFile(ref,c.toDataURL('image/png'));window.__pictures.push(ref);};
  await draw('media/wide-pair.png',3840,1080);await draw('media/flat-photo.png',1920,1080);
 });
 const choose=async name=>{await field.getByRole('button',{name:assetText.field.choose,exact:true}).click();await page.locator('.asset-chooser').getByRole('option').filter({hasText:name}).click();};
 await choose('wide-pair');
 await expect.poll(async()=>(await sceneOf('flat')).stereoThumbnail||'',{timeout:30000}).toMatch(/^media\/stereo-(?!capture)/);
 const chosen=(await sceneOf('flat')).stereoThumbnail;
 await expect(status).toHaveText(t.custom);
 const chosenPair=await measure(chosen);
 assert.deepEqual([chosenPair.width,chosenPair.height],[1280,360]);
 assert.ok(chosenPair.centre.redL?.n>200000&&!chosenPair.centre.redR&&chosenPair.centre.blueR?.n>200000&&!chosenPair.centre.blueL,'left half from the left, right half from the right');
 await choose('flat-photo');
 await expect(status).toHaveText(t.refused);
 assert.equal((await sceneOf('flat')).stereoThumbnail,chosen,'a refused picture changes nothing');
 await page.screenshot({path:path.join(out,'refused.png')});
 await field.getByRole('button',{name:assetText.field.clear,exact:true}).click();
 await expect.poll(async()=>'stereoThumbnail' in await sceneOf('flat')).toBe(false);
 await expect(status).toHaveText(t.none);
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 await expect.poll(async()=>(await sceneOf('flat')).stereoThumbnail).toBe(chosen);
 await expect(status).toHaveText(t.custom);
 // The Assets tab lists the preview where it is used.
 assert.equal(await field.locator('[data-asset-place]').getAttribute('data-asset-place'),'scene:flat:stereo');

 // 6. Pairs captured by the first build. A fresh window on a tour made yesterday: its old pairs on disk, drawn as that
 // build drew them (the near wall on the window, the far wall a thirtieth of the width behind it).
 const old={scene:'media/stereo-capture-0a0a0a0a-0000-4000-8000-000000000000.jpg',view:'media/stereo-capture-0b0b0b0b-0000-4000-8000-000000000000.jpg',back:'media/stereo-capture-0d0d0d0d-0000-4000-8000-000000000000.jpg',own:'media/stereo-0c0c0c0c-0000-4000-8000-000000000000.jpg'};
 const oldShift=STEREO_BUDGET*eyeWidth;
 const drawOld=await page.evaluate(async({eyeWidth,oldShift,red,blue})=>{
  const c=document.createElement('canvas');c.width=eyeWidth*2;c.height=360;const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,c.width,c.height);
  for(const [half,shift] of [[0,0],[1,oldShift]]){x.fillStyle='#f00';x.fillRect(half*eyeWidth+red-60,100,120,160);x.fillStyle='#00f';x.fillRect(half*eyeWidth+blue+shift-60,60,120,200);}
  return c.toDataURL('image/jpeg',.95);
 },{eyeWidth,oldShift,red:pair.centre.redL.x,blue:pair.centre.blueL.x});
 for(const ref of Object.values(old))await fs.writeFile(path.join(projectRoot,ref),Buffer.from(drawOld.split(',')[1],'base64'));
 const yesterday=structuredClone(await tour());
 const [oldScene,ownScene]=[yesterday.scenes.find(x=>x.id==='near'),yesterday.scenes.find(x=>x.id==='empty')];
 // The scene opens in Free fly, as a tour whose scenes offer no Viewpoints mode does (and as Studio does after the author chose Free fly).
 oldScene.modes=['fly'];oldScene.stereoThumbnail=old.scene;oldScene.viewpoints.find(v=>v.id==='side').stereoThumbnail=old.view;
 // A chosen pair on another scene whose thumbnail is its starting view: it stays, whatever Studio captures there.
 ownScene.stereoThumbnail=old.own;ownScene.viewpoints[0].rotation=[0,0,0];
 // A view of that scene with an old pair, which the author goes to while the scene is still opening.
 ownScene.viewpoints.push({id:'back',name:'Back view',position:[.2,1.7,3],rotation:[0,-.05,0],thumbnail:ownScene.viewpoints[0].thumbnail||oldScene.viewpoints[0].thumbnail,stereoThumbnail:old.back});
 yesterday.startScene='near';
 for(const s of yesterday.scenes)for(const v of s.viewpoints)assert.ok(v.id==='start'&&s.id==='flat'||v.thumbnail||s.id==='flat','every view has its picture, as a tour made yesterday has');
 assert.ok(isOutdatedCapture(old.scene)&&isOutdatedCapture(old.view)&&isOutdatedCapture(old.back)&&!isOutdatedCapture(old.own));
 const second=await browser.newContext({viewport:{width:1280,height:800}}),page2=await second.newPage();
 page2.on('pageerror',error=>errors.push(error.message));page2.on('dialog',dialog=>void dialog.accept());
 const saved2=[];
 await page2.exposeFunction('__savePreview',async(data,captured)=>{
  const match=/^data:image\/jpeg;base64,(.+)$/.exec(data);if(!match)throw Error('Studio could not save the 3D preview.');
  await new Promise(resolve=>setTimeout(resolve,1500));   // a slow disk: long enough to see the line
  const ref=`media/stereo-${captured?'capture-eyes-':''}${String(100+saved2.length).padStart(8,'0')}-0000-4000-8000-000000000000.jpg`;
  await fs.writeFile(path.join(projectRoot,ref),Buffer.from(match[1],'base64'));saved2.push({ref,captured});return {ref};
 });
 await page2.addInitScript(({project,base})=>{
  const hosting={assetBaseUrl:'./',sceneUrls:{}};
  window.__making=[];
  new MutationObserver(()=>{const line=document.querySelector('.stereo-preview-field .loading-line, .stereo-preview-field [role=status]');if(line)window.__making.push(line.textContent);}).observe(document,{subtree:true,childList:true,characterData:true});
  const known={
   onImportQueue:()=>()=>{},getImportQueue:async()=>({revision:0,paused:false,activeId:null,jobs:[]}),onProgress:()=>()=>{},listRecentProjects:async()=>[],
   openProject:async()=>({project,hosting,path:'C:\\Tours\\Stereo walls',base}),
   getPublishStatus:async()=>({current:'local',state:'in-sync',links:[]}),
   assetFacts:async()=>({refs:{},notUsed:[]}),
   savePreview:(data,captured)=>window.__savePreview(data,captured),
  };
  window.studio=new Proxy(known,{get:(target,key)=>key in target?target[key]:typeof key==='string'&&/^on[A-Z]/.test(key)?()=>()=>{}:async()=>undefined});
 },{project:yesterday,base});
 await page2.goto(origin+'/editor.html?radixBackend=webgpu-gl&diagnostics=1');
 await page2.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:'File',exact:true}).click();
 await page2.getByRole('menuitem',{name:'Open project',exact:true}).click();
 await expect(page2.locator('.project-name')).toContainText('Saved project');
 const tour2=()=>page2.evaluate(()=>structuredClone(window.__studioCloseState().project));
 const scene2=async id=>(await tour2()).scenes.find(s=>s.id===id);
 const inspector2=page2.locator('aside.inspector');
 const details2=inspector2.locator('details').filter({has:page2.locator('summary',{hasText:'Scene thumbnail'})});
 await details2.locator('summary').waitFor();if(!await details2.evaluate(d=>d.open))await details2.locator('summary').click();
 await expect.poll(async()=>(await scene2('near')).stereoThumbnail,{timeout:120000}).toMatch(/^media\/stereo-capture-eyes-/);
 assert.equal(await page2.evaluate(()=>window.tourRuntime.mode),'fly','the scene opened in Free fly');
 const remade=(await scene2('near')).stereoThumbnail;
 assert.ok(await page2.evaluate(text=>window.__making.includes(text),t.making),'"Making the 3D preview…" while it was made');
 await expect(inspector2.locator('.stereo-preview-field .stereo-preview-status')).toHaveText(t.captured);
 const remadePair=await measure(remade),oldPair=await measure(old.scene);
 const oldFar=oldPair.centre.blueR.x-oldPair.centre.blueL.x,newFar=remadePair.centre.blueR.x-remadePair.centre.blueL.x;
 console.log(`old pair: far wall ${oldFar.toFixed(2)} px behind the window; captured again: ${newFar.toFixed(2)} px (${remade})`);
 assert.ok(Math.abs(remadePair.centre.redR.x-remadePair.centre.redL.x)<=3,'the near wall on the window');
 assert.ok(newFar>=3&&newFar<oldFar*.6,`the far wall is less deep than in the old pair: ${newFar.toFixed(2)} px against ${oldFar.toFixed(2)} px`);
 // Undo-neutral, as a view's automatic picture: nothing to undo.
 await expect(page2.locator('.workspace-toolbar').getByRole('button',{name:'Undo',exact:true})).toBeDisabled();
 assert.equal((await scene2('near')).viewpoints.find(v=>v.id==='side').stereoThumbnail,old.view,'a view not shown yet keeps its old pair');
 // The old view pair: captured again when the view is shown.
 await page2.evaluate(()=>window.tourRuntime.jump('side'));
 await expect.poll(async()=>(await scene2('near')).viewpoints.find(v=>v.id==='side').stereoThumbnail,{timeout:120000}).toMatch(/^media\/stereo-capture-eyes-/);
 // Refresh starting screenshot: a line from the click, the right one for each step.
 await page2.getByRole('listbox',{name:'Scenes',exact:true}).getByRole('option',{name:/^1\. Two walls/}).click();
 await details2.locator('summary').waitFor();if(!await details2.evaluate(d=>d.open))await details2.locator('summary').click();
 const line2=inspector2.locator('.stereo-preview-field .loading-line');
 await page2.evaluate(()=>{window.__making.length=0;});
 await inspector2.getByRole('button',{name:'Refresh starting screenshot',exact:true}).click();
 await expect(line2).toContainText(t.refreshing,{timeout:500});
 await expect(line2).toContainText(t.making,{timeout:60000});
 await expect.poll(async()=>(await scene2('near')).stereoThumbnail,{timeout:120000}).not.toBe(remade);
 assert.match((await scene2('near')).stereoThumbnail,/^media\/stereo-capture-eyes-/);
 const lines=await page2.evaluate(()=>window.__making.filter(Boolean));
 assert.ok(lines.indexOf(t.refreshing)>=0&&lines.indexOf(t.making)>lines.indexOf(t.refreshing),'first the screenshot, then the 3D preview: '+JSON.stringify([...new Set(lines)]));
 const before2=saved2.length;
 // The other scene, and a view of it the author goes to before it has opened: the view's old pair is captured again
 // once the scene is drawn, the scene opens at that view, and the chosen pair of its starting view is untouched.
 await page2.evaluate(()=>{const rt=window.tourRuntime;window.__early=new Promise(resolve=>{const tick=()=>{if(rt.active?.id==='empty'&&!rt.ready){rt.jump('back');resolve(true);}else if(rt.active?.id==='empty')resolve(false);else requestAnimationFrame(tick);};tick();});});
 await page2.getByRole('listbox',{name:'Scenes',exact:true}).getByRole('option',{name:/^2\. Open sky/}).click();
 assert.equal(await page2.evaluate(()=>window.__early),true,'went to the view while the scene was opening');
 await expect.poll(async()=>(await scene2('empty')).viewpoints.find(v=>v.id==='back').stereoThumbnail,{timeout:120000}).toMatch(/^media\/stereo-capture-eyes-/);
 assert.equal(await page2.evaluate(()=>window.tourRuntime.currentViewpoint),'back','the scene opened at the view the author went to');
 await page2.evaluate(()=>window.tourRuntime.jump('start'));
 const count=saved2.length;await page2.waitForTimeout(5000);
 assert.equal((await scene2('empty')).stereoThumbnail,old.own,'the chosen pair is untouched');
 assert.equal(saved2.length,count,'nothing saved for it');
 assert.equal(count,before2+1,'one pair for the view');
 assert.deepEqual(saved2.map(x=>x.captured),[true,true,true,true]);
 await page2.screenshot({path:path.join(out,'old-pairs.png')});
 await second.close();

 assert.deepEqual(errors,[]);
 console.log(`stereo preview check ok; first eye ${camera.firstEye.toFixed(1)} ms on this machine; pictures in ${out}`);
}finally{
 await browser?.close();await server.close();
}
