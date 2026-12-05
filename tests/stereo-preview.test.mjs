import test from 'node:test';
import assert from 'node:assert/strict';
import {STEREO_SIZE,STEREO_BUDGET,STEREO_IPD,cardMagnification,cardDisparity,eyeDisparity,visitorMetre,isOutdatedCapture,SIDE_BY_SIDE_REFUSAL,percentile,depthRange,stereoBase,eyeShift,disparity,horizontalFov,rayGrid,isSideBySide,sideBySideIssue,eyeCrops,previewReference,isCapturedPreview} from '../shared/stereo-preview.mjs';
import {ProjectSchema,blankProject,newScene,allReferences} from '../shared/project.mjs';
import {scenePicture,sceneStereoPicture,sceneStereoPictureUrl} from '../shared/viewpoints.mjs';

const deg=d=>d*Math.PI/180;
const close=(actual,expected,tolerance,message)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${message??''} ${actual} is not ${expected} ± ${tolerance}`);

test('the saved picture is 1280 × 360, each eye 640 × 360',()=>{
 assert.deepEqual({...STEREO_SIZE},{width:1280,height:360});
 assert.equal(STEREO_BUDGET,1/30);
});

test('percentiles interpolate between the nearest ranks',()=>{
 const list=[5,1,4,2,3,6,7,8,9,10];
 assert.equal(percentile(list,0),1);
 assert.equal(percentile(list,1),10);
 assert.equal(percentile(list,.5),5.5);
 close(percentile(list,.05),1.45,1e-12);
 close(percentile(list,.95),9.55,1e-12);
 assert.ok(Number.isNaN(percentile([],.5)));
 assert.deepEqual(list,[5,1,4,2,3,6,7,8,9,10],'the list is not sorted in place');
});

test('depth range: 5th and 95th percentile, infinite far with open sky, nothing with fewer than six hits',()=>{
 const all=Array.from({length:35},(_,i)=>1+i*.1);
 const range=depthRange(all,35);
 close(range.near,percentile(all,.05),1e-12);close(range.far,percentile(all,.95),1e-12);
 assert.ok(Number.isFinite(range.far));
 assert.equal(depthRange(all.slice(0,20),35).far,Infinity,'20 hits of 35');
 assert.equal(depthRange(all.slice(0,26),35).far,Infinity,'26 of 35 is under three quarters');
 assert.ok(Number.isFinite(depthRange(all.slice(0,27),35).far),'27 of 35 is three quarters or more');
 assert.equal(depthRange(all.slice(0,5),35),null,'5 hits');
 assert.ok(depthRange(all.slice(0,6),35),'6 hits');
 assert.equal(depthRange([1,2,3,NaN,-1,0,Infinity,4,5],35),null,'only finite positive distances count');
 assert.equal(depthRange(all.slice(0,20)).far,Infinity,'7 × 5 rays by default');
});

test('stereo base: one interpupillary distance in the visitor\'s metres, under the comfort ceiling',()=>{
 assert.equal(STEREO_IPD,.063);
 const hfov=deg(79.3);
 close(stereoBase({near:2,far:12,hfov}),.063,1e-12,'2 m to 12 m: the eyes');
 close(stereoBase({near:10,far:Infinity,hfov}),.063,1e-12,'10 m to open sky: the eyes, not 0.55 m as before');
 close(stereoBase({near:4,far:24,hfov,unit:.4}),.0252,1e-12,'a visitor\'s metre of 0.4 world units: 0.063 × 0.4');
 close(stereoBase({near:2,far:12,hfov,ipd:.07}),.07,1e-12,'another IPD');
 // the comfort ceiling: open sky behind something 0.5 m away; it binds below ipd / (2·tan(hfov/2)·budget)
 const ceiling=2*Math.tan(hfov/2)/30/(1/.5);
 close(stereoBase({near:.5,far:Infinity,hfov}),ceiling,1e-12,'0.5 m: the ceiling');
 close(.063/(2*Math.tan(hfov/2)/30),1.141,.001,'where the ceiling starts to bind with open sky');
 close(stereoBase({near:.2,far:.2,hfov}),.04,1e-12,'one distance, 0.2 m: 0.2 × near');
 assert.equal(stereoBase({near:0,far:Infinity,hfov}),0);
 assert.equal(stereoBase({near:1,far:Infinity,hfov:0}),0);
});

test('stereo base at a VR scale: the visitor\'s metre is 1 / VR scale world units (issue #50)',()=>{
 // NAVIGATION_SETTINGS.md: 2× makes the world feel twice as large; tracked movement and eye separation occupy half as many tour units.
 close(visitorMetre(1),1,0,'VR scale 1: one world unit');
 close(visitorMetre(2.5),.4,1e-12,'VR scale 2.5: 0.4 world units');
 close(visitorMetre(.02),50,1e-9,'VR scale 0.02: 50 world units');
 assert.equal(visitorMetre(0),1);assert.equal(visitorMetre(NaN),1);assert.equal(visitorMetre(-2),1);
 const hfov=deg(79.3);
 close(stereoBase({near:2,far:12,hfov,unit:visitorMetre(1)}),.063,1e-12,'VR scale 1, 2 m to 12 m: the eyes, 63 mm');
 close(stereoBase({near:4,far:24,hfov,unit:visitorMetre(2.5)}),.0252,1e-12,'VR scale 2.5, the world feels larger: the eyes are 25.2 mm of world');
 // An aerial view shown small (VR scale 0.02): the visitor is a giant, eyes 3.15 m apart in world units. The ceilings
 // stay above it: maxRatio × near is 20 m, and the budget base with open sky behind 100 m is 5.5 m.
 close(stereoBase({near:100,far:Infinity,hfov,unit:visitorMetre(.02)}),3.15,1e-9,'VR scale 0.02, 100 m to open sky: 0.063 / 0.02 = 3.15 m');
 assert.ok((2*Math.tan(hfov/2)/30)/(1/100)>3.15&&.2*100>3.15,'neither ceiling binds');
 assert.ok(stereoBase({near:100,far:Infinity,hfov,unit:visitorMetre(.02)})>1000*stereoBase({near:100,far:Infinity,hfov,unit:.02}),'not 0.063 × 0.02 (1.26 mm), as before');
 // Closer at that scale the comfort ceiling still holds the pair to the budget.
 close(disparity(Infinity,{base:stereoBase({near:20,far:Infinity,hfov,unit:visitorMetre(.02)}),near:20,hfov}),STEREO_BUDGET,1e-12,'20 m below: the ceiling');
});

test('the card is a window: a visitor\'s disparity at the starting view times the card\'s magnification (worked numbers)',()=>{
 // A view 80° wide on the home's grid card, 13.7° wide; the nearest wall at 2 m (on the window), another at 12 m.
 const hfov=deg(80),cardAngle=deg(13.7),near=2,base=stereoBase({near,far:12,hfov});
 const m=cardMagnification(cardAngle,hfov);
 close(m,.14251,1e-4,'the card shows the view at 0.1425 of its size');
 // standing at the starting view, a visitor's eyes see the 12 m wall 1.50° (26.25 mrad) behind the 2 m wall
 const real=eyeDisparity(12,{near});
 close(real,.02625,1e-12,'0.063 × (1/2 − 1/12)');
 close(real*180/Math.PI,1.504,.001);
 // on the card: the same times m, 0.214°; as a share of the picture's width 1.56 %, 10 px of a 640 px eye
 const card=cardDisparity(12,{base,near,hfov,cardAngle});
 close(card,m*real,1e-12,'on the card, the visitor\'s own disparity times m');
 close(card*180/Math.PI,.2143,.0005);
 close(disparity(12,{base,near,hfov})*640,10.01,.01);
 // before: the base fitted the view (0.134 m), 2.1 times a visitor's depth here; at 10 m to open sky 0.55 m, 8.8 times
 const old=(2*Math.tan(hfov/2)/30)/(1/2-1/12);close(old/base,2.13,.01);
 close(.5536/.063,8.79,.01);
 // every card size keeps depth in proportion to size: the hero card (25°) has more of both
 const hero=deg(25);close(cardDisparity(12,{base,near,hfov,cardAngle:hero})/cardMagnification(hero,hfov),real,1e-12);
 // nothing in front of the window
 assert.ok(disparity(1.99,{base,near,hfov})<0&&disparity(near,{base,near,hfov})===0&&disparity(Infinity,{base,near,hfov})>0);
});

test('after the shift the nearest thing has no disparity, and the farthest at most the budget',()=>{
 for(const [near,far] of [[.4,Infinity],[1.15,Infinity],[10,Infinity],[2,40]]){
  const hfov=deg(79.3),base=stereoBase({near,far,hfov});
  close(disparity(near,{base,near,hfov}),0,1e-12,`near ${near}`);
  assert.ok(disparity(far,{base,near,hfov})<=STEREO_BUDGET+1e-12,`far ${far}`);
  assert.ok(disparity(near*3,{base,near,hfov})>0,'farther is behind the window');
 }
 const hfov=deg(79.3);close(disparity(Infinity,{base:stereoBase({near:.4,far:Infinity,hfov}),near:.4,hfov}),STEREO_BUDGET,1e-12,'the ceiling at 0.4 m');
 close(disparity(Infinity,{base:stereoBase({near:10,far:Infinity,hfov}),near:10,hfov}),.063/(2*Math.tan(hfov/2))/10,1e-12,'a far scene: a visitor\'s small depth');
});

test('the eye shift puts the near point on the same pixel in both eyes',()=>{
 const hfov=deg(79.3),near=1.15,base=stereoBase({near,far:Infinity,hfov}),width=640;
 const shift=eyeShift({base,near,hfov,width});
 // The left camera, moved left by base/2, sees the near point straight ahead this many pixels right of centre.
 const seen=(base/2)/(near*Math.tan(hfov/2))*width/2;
 close(shift,seen,1e-9);
 // disparity in pixels at depth z: what the two eyes see, each moved by its shift
 const at=(z,side)=>-side*(base/2)/(z*Math.tan(hfov/2))*width/2;
 const left=z=>at(z,-1)-shift,right=z=>at(z,1)+shift;
 close(right(near)-left(near),0,1e-9);
 close((right(5)-left(5))/width,disparity(5,{base,near,hfov}),1e-12);
});

test('horizontal field of view of a 16:9 eye from three\'s vertical fov',()=>{
 close(horizontalFov(65),2*Math.atan(Math.tan(deg(32.5))*16/9),1e-12);
 close(horizontalFov(90,1),deg(90),1e-12);
});

test('the ray grid is 7 × 5 cell centres in device coordinates, row by row from the top left',()=>{
 const grid=rayGrid();
 assert.equal(grid.length,35);
 close(grid[0][0],-1+1/7,1e-12);close(grid[0][1],1-1/5,1e-12);
 close(grid[34][0],1-1/7,1e-12);close(grid[34][1],-1+1/5,1e-12);
 assert.deepEqual(grid[17],[0,0]);
});

test('side-by-side pictures: accepted from 2.6:1 to 4:1, cropped to 16:9 about each half\'s middle',()=>{
 assert.equal(sideBySideIssue(3840,1080),'');
 assert.deepEqual(eyeCrops(3840,1080),[{x:0,y:0,width:1920,height:1080},{x:1920,y:0,width:1920,height:1080}]);
 assert.equal(sideBySideIssue(1920,1080),SIDE_BY_SIDE_REFUSAL);
 assert.equal(sideBySideIssue(2560,800),'');
 assert.deepEqual(eyeCrops(2560,800),[{x:0,y:40,width:1280,height:720},{x:1280,y:40,width:1280,height:720}]);
 assert.deepEqual(eyeCrops(1280,360),[{x:0,y:0,width:640,height:360},{x:640,y:0,width:640,height:360}]);
 // wider than 16:9 halves keep the full height and are cut at the sides
 assert.deepEqual(eyeCrops(4000,1000),[{x:111,y:0,width:1778,height:1000},{x:2111,y:0,width:1778,height:1000}]);
 assert.ok(isSideBySide(2600,1000)&&isSideBySide(4000,1000));
 assert.ok(!isSideBySide(2599,1000)&&!isSideBySide(4001,1000)&&!isSideBySide(0,0)&&!isSideBySide(NaN,1));
 assert.match(SIDE_BY_SIDE_REFUSAL,/^This is not a side-by-side pair\./);
});

test('schema: a scene parses with and without a stereo preview; allReferences lists it',()=>{
 const p=blankProject(),a=newScene('a','Arcade','a.sog'),b=newScene('b','Boathouse','b.sog');
 p.scenes=[a,b];p.startScene='a';
 b.stereoThumbnail='media/b-pair.jpg';
 const parsed=ProjectSchema.parse(p);
 assert.equal('stereoThumbnail' in parsed.scenes[0],false);
 assert.equal(parsed.scenes[1].stereoThumbnail,'media/b-pair.jpg');
 assert.ok(allReferences(parsed).includes('media/b-pair.jpg'));
 assert.ok(!allReferences(ProjectSchema.parse(blankProject())).some(ref=>/pair/.test(ref)));
});

test('the stereo picture is asked for only by name; every other surface keeps the flat picture',()=>{
 const s=newScene('a','Arcade','a.sog');
 s.viewpoints[0].thumbnail='data:image/jpeg;base64,AAAA';
 assert.equal(sceneStereoPicture(s),'');assert.equal(sceneStereoPictureUrl(s,'https://example.org/tour/'),'');
 s.stereoThumbnail='media/pair.jpg';
 assert.equal(sceneStereoPicture(s),'media/pair.jpg');
 assert.equal(sceneStereoPictureUrl(s,'https://example.org/tour/'),'https://example.org/tour/media/pair.jpg');
 assert.equal(scenePicture(s),'data:image/jpeg;base64,AAAA','the flat picture is unchanged');
 assert.equal(sceneStereoPicture(null),'');
});

test('captured and chosen previews are told apart by their file name',()=>{
 const id='0b6f7d1e-2c4a-4f7e-9d61-5a0c2e8b9f11';
 assert.equal(previewReference(true,id),'media/stereo-capture-eyes-'+id+'.jpg');
 assert.ok(!isOutdatedCapture(previewReference(true,id))&&!isOutdatedCapture(previewReference(false,id)));
 assert.ok(isOutdatedCapture('media/stereo-capture-'+id+'.jpg')&&isCapturedPreview('media/stereo-capture-'+id+'.jpg'),'a capture made with the old base is captured again');
 assert.equal(previewReference(false,id),'media/stereo-'+id+'.jpg');
 assert.ok(isCapturedPreview(previewReference(true,id)));
 assert.ok(!isCapturedPreview(previewReference(false,id)));
 assert.ok(!isCapturedPreview('media/harbour-pair.jpg')&&!isCapturedPreview('')&&!isCapturedPreview(undefined));
});

test('a view\'s stereo preview: a file in media/ beside the tour, listed, published, warned of, and found for its VR cards',async()=>{
 const {assetPlaces}=await import('../shared/assets.mjs');
 const {sceneReadiness,publishedWithout}=await import('../shared/publish-readiness.mjs');
 const {viewStereoPicture,viewStereoPictureUrl}=await import('../shared/viewpoints.mjs');
 const p=blankProject(),s=newScene('a','Arcade','a.sog');p.scenes=[s];p.startScene='a';
 s.viewpoints.push({id:'gate',name:'Gate',position:[0,1.7,0],rotation:[0,0,0],stereoThumbnail:'media/stereo-capture-eyes-1.jpg'});
 const parsed=ProjectSchema.parse(p);
 assert.equal(parsed.scenes[0].viewpoints[1].stereoThumbnail,'media/stereo-capture-eyes-1.jpg');
 assert.ok(allReferences(parsed).includes('media/stereo-capture-eyes-1.jpg'),'travels with a published tour');
 // its VR cards: its own pair; the starting view uses the scene's captured pair, not a chosen one
 assert.equal(viewStereoPicture(s,s.viewpoints[1]),'media/stereo-capture-eyes-1.jpg');
 assert.equal(viewStereoPictureUrl(s,s.viewpoints[1],'https://example.org/tour/'),'https://example.org/tour/media/stereo-capture-eyes-1.jpg');
 assert.equal(viewStereoPicture(s,s.viewpoints[0]),'');
 s.stereoThumbnail='media/stereo-capture-eyes-2.jpg';assert.equal(viewStereoPicture(s,s.viewpoints[0]),'media/stereo-capture-eyes-2.jpg');
 s.stereoThumbnail='media/harbour-pair.jpg';assert.equal(viewStereoPicture(s,s.viewpoints[0]),'','a chosen scene picture is the scene card\'s, not the view\'s');
 // a missing file: one warning line naming the view, and the published copy leaves it out (its cards stay flat)
 const files={'media/stereo-capture-eyes-1.jpg':'missing'};
 const lines=sceneReadiness(parsed,{},files).filter(line=>line.topic==='stereo');
 assert.deepEqual(lines.map(line=>[line.viewpointId,line.viewpointName,line.reason,line.reference]),[['gate','Gate','missing','media/stereo-capture-eyes-1.jpg']]);
 assert.equal('stereoThumbnail' in publishedWithout(parsed,{},files).scenes[0].viewpoints[1],false);
 assert.equal(publishedWithout(parsed,{},{}).scenes[0].viewpoints[1].stereoThumbnail,'media/stereo-capture-eyes-1.jpg');
 // the Assets tab: an image place of the view's own, which Remove clears
 const entry=assetPlaces(parsed).find(e=>e.ref==='media/stereo-capture-eyes-1.jpg');
 assert.equal(entry.group,'images');
 assert.deepEqual(entry.places.map(place=>[place.key,place.kind,place.viewpointId,place.field]),[['view:a:gate:stereo','view-stereo','gate','stereoThumbnail']]);
});

// Pairs captured by the first build (media/stereo-capture-<id>.jpg, several times a visitor's depth): headset cards show
// the flat picture instead, the readiness list names them with what to do (never blocking), and a chosen pair is never one.
test('a pair captured by the first build: flat on VR cards, named before publishing, a chosen one untouched',async()=>{
 const {sceneReadiness,publishedWithout}=await import('../shared/publish-readiness.mjs');
 const {viewStereoPicture}=await import('../shared/viewpoints.mjs');
 const {registerHooks}=await import('node:module');
 const hook=registerHooks({resolve(specifier,context,next){if(specifier==='./publish-wording'&&context.parentURL?.endsWith('/publish-panel-text.ts'))return next('./publish-wording.ts',context);return next(specifier,context);}});
 const {readiness}=await import('../src/publish-panel-text.ts');hook.deregister();
 const id='0b6f7d1e-2c4a-4f7e-9d61-5a0c2e8b9f11',oldRef='media/stereo-capture-'+id+'.jpg',newRef='media/stereo-capture-eyes-'+id+'.jpg',chosen='media/stereo-'+id+'.jpg';
 const p=blankProject(),a=newScene('a','Arcade','a.sog'),b=newScene('b','Bridge','b.sog');p.scenes=[a,b];p.startScene='a';
 a.thumbnailMode='starting-view';a.stereoThumbnail=oldRef;a.viewpoints.push({id:'gate',name:'Gate',position:[0,1.7,0],rotation:[0,0,0],stereoThumbnail:oldRef.replace('0b6f','1b6f')});
 b.thumbnailMode='starting-view';b.stereoThumbnail=chosen;
 const parsed=ProjectSchema.parse(p),[sa,sb]=parsed.scenes;
 assert.equal(sceneStereoPicture(sa),'','the scene card is flat');
 assert.equal(sceneStereoPictureUrl(sa,'https://example.org/tour/'),'');
 assert.equal(viewStereoPicture(sa,sa.viewpoints[0]),'','the starting view\'s card is flat');
 assert.equal(viewStereoPicture(sa,sa.viewpoints[1]),'','the view\'s card is flat, not the scene\'s pair');
 assert.equal(sceneStereoPicture(sb),chosen,'a chosen pair is shown as supplied');
 sa.stereoThumbnail=newRef;assert.equal(sceneStereoPicture(sa),newRef);assert.equal(viewStereoPicture(sa,sa.viewpoints[0]),newRef);sa.stereoThumbnail=oldRef;
 const lines=sceneReadiness(parsed,{},{}).filter(line=>line.topic==='stereo');
 assert.deepEqual(lines.map(line=>[line.sceneId,line.viewpointId,line.reason]),[['a',undefined,'outdated'],['a','gate','outdated']]);
 assert.equal(readiness.line(lines[0]),'Its 3D preview for VR was made by an earlier version of Studio, so headset visitors see its flat picture instead. Refresh starting screenshot, in the scene’s properties, makes it again.');
 assert.equal(readiness.line(lines[1]),'View “Gate”: Its 3D preview for VR was made by an earlier version of Studio, so headset visitors see its flat picture instead. Show this view in Studio and it is made again.');
 // A missing old file is said to be missing, once.
 assert.deepEqual(sceneReadiness(parsed,{},{[oldRef]:'missing'}).filter(line=>line.topic==='stereo'&&!line.viewpointId).map(line=>line.reason),['missing']);
 // Never blocking: the published copy is the tour as it is (the viewer shows it flat).
 assert.equal(publishedWithout(parsed,{},{}).scenes[0].stereoThumbnail,oldRef);
});
