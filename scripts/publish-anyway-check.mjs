// Issue #44, part B: in Studio, publish to a folder a tour with a stale scene picture, a voxel collision whose binary
// is missing and an older GLB collision the viewer does not walk on. The warnings name the scenes; Publish anyway
// finishes; the website does not ship those as if they worked; the project on disk is left exactly as it was.
//   npm run build, then: node scripts/publish-anyway-check.mjs   (SPARK_PACKAGED=1 uses release/win-unpacked)
import {_electron as electron,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {blankProject,newScene} from '../shared/project.mjs';
import {scenePicture} from '../shared/viewpoints.mjs';
import {singleSogFixture} from '../tests/sog-fixtures.mjs';
import {floorGlb} from '../tests/fixtures.mjs';
import {voxelScene} from '../tests/voxel-fixture.mjs';

const root=await fs.mkdtemp(path.join(os.tmpdir(),'studio-publish-anyway-')),folder=path.join(root,'Tour'),output=path.join(root,'Website'),launcher=path.join(root,'fixture-launcher.exe');
await fs.mkdir(output);await fs.writeFile(launcher,'Disposable launcher fixture');
for(const dir of ['config','media','colliders/hall','colliders/cellar','colliders/barn'])await fs.mkdir(path.join(folder,dir),{recursive:true});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEklEQVR42mNk+M9QzwAEjDAGACCDAv8cI7IoAAAAAElFTkSuQmCC','base64');
const stored='data:image/png;base64,'+png.toString('base64');
await fs.writeFile(path.join(folder,'main.sog'),await singleSogFixture());
await fs.writeFile(path.join(folder,'media','hall.png'),png);
const {metadata,buffer}=voxelScene({size:[2,2,2]}).box(0,0,0,2,.2,2).octree();
await fs.writeFile(path.join(folder,'colliders/hall/scene.voxel.json'),JSON.stringify(metadata));await fs.writeFile(path.join(folder,'colliders/hall/scene.voxel.bin'),Buffer.from(buffer));
await fs.writeFile(path.join(folder,'colliders/cellar/scene.voxel.json'),JSON.stringify(metadata)); // its .voxel.bin is missing
await fs.writeFile(path.join(folder,'colliders/barn/floor.glb'),floorGlb());
const walk=s=>{s.modes=['jumps','fly','explore'];};
const project=blankProject();project.title='Publish anyway';
project.scenes=[
 Object.assign(newScene('hall','Hall','main.sog'),{thumbnailMode:'custom',thumbnail:'media/hall.png',collider:'colliders/hall/scene.voxel.json'}),
 // An older tour's picture path whose folder has since moved away; its starting view has a stored picture.
 Object.assign(newScene('attic','Attic','main.sog'),{thumbnail:'old place/attic.png'}),
 Object.assign(newScene('cellar','Cellar','main.sog'),{collider:'colliders/cellar/scene.voxel.json'}),
 Object.assign(newScene('barn','Barn','main.sog'),{collider:'colliders/barn/floor.glb'}),
];
walk(project.scenes[0]);walk(project.scenes[2]);walk(project.scenes[3]);
project.scenes[1].viewpoints[0].thumbnail=stored;
for(const s of project.scenes.slice(2))s.viewpoints[0].thumbnail=stored;
project.startScene='hall';
const tourJson=JSON.stringify(project),hostingJson=JSON.stringify({assetBaseUrl:'./',sceneUrls:{}});
await fs.writeFile(path.join(folder,'config/tour.json'),tourJson);await fs.writeFile(path.join(folder,'config/hosting.json'),hostingJson);

const app=await electron.launch({...process.env.SPARK_PACKAGED?{executablePath:path.resolve('release/win-unpacked/3DGS Perspectives Studio.exe'),args:['--enable-unsafe-swiftshader']}:{args:['.','--enable-unsafe-swiftshader']},
 env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
try{
 await app.evaluate(({app,dialog},{folder,launcher})=>{
  const publish=process.mainModule.require(app.getAppPath()+'/desktop/publish-run.cjs'),create=publish.createPublishRun;
  publish.createPublishRun=options=>create({...options,launcher});
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});
 },{folder,launcher});
 const page=await app.firstWindow();page.setDefaultTimeout(30000);
 const button=name=>page.getByRole('button',{name,exact:true});
 await button('File').click();await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 await expect(button('Publish')).toBeEnabled();await button('Publish').click();
 const pane=page.locator('.publish-panel');
 await pane.locator('.publish-tile').filter({hasText:/^A folder on this computer/}).click();
 await app.evaluate(({dialog},output)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[output]});},output);
 await pane.locator('.publish-folder-row button').click();
 await expect(pane.getByRole('textbox',{name:'Folder',exact:true})).toHaveValue(output);
 await pane.getByRole('button',{name:'Publish',exact:true}).click();
 // The warnings: one line per scene and topic, in plain words.
 await pane.locator('.publish-readiness').waitFor();
 const lines=await pane.locator('.publish-readiness-lines li span').evaluateAll(items=>items.map(item=>item.innerText.replace(/\s+/g,' ').trim()));
 assert.deepEqual(lines,[
  'Attic Its picture points to old place/attic.png, an old place that no longer exists. Visitors see another picture of the scene instead.',
  'Cellar Its collision colliders/cellar/scene.voxel.json is missing from the tour files, so Walk is not available there.',
  'Barn Its collision was made by an older Studio, so Walk is not available there. Generate collision again.',
 ]);
 await pane.locator('.publish-readiness').screenshot({path:path.join(root,'warnings.png')});
 await pane.getByRole('button',{name:'Publish anyway',exact:true}).click();
 await expect(pane.getByRole('heading',{name:'The folder is up to date',exact:true})).toBeVisible({timeout:60000}).catch(async error=>{console.error(await pane.innerText().catch(()=>''));throw error;});
 // The website: the stale picture and the two collisions are left out, with Walk where it needed them.
 const site=JSON.parse(await fs.readFile(path.join(output,'config/tour.json'),'utf8'));
 const byId=Object.fromEntries(site.scenes.map(s=>[s.id,s]));
 assert.equal(scenePicture(byId.hall),'media/hall.png');assert.ok((await fs.stat(path.join(output,'media/hall.png'))).size>0);
 assert.equal(byId.attic.thumbnail,'','the stale picture path is not published');assert.equal(scenePicture(byId.attic),stored,'the Attic card shows its starting view picture');
 assert.equal(byId.hall.collider,'colliders/hall/scene.voxel.json');assert.ok(byId.hall.modes.includes('explore'));
 assert.ok((await fs.stat(path.join(output,'colliders/hall/scene.voxel.bin'))).size>0,'a working collision is published whole');
 for(const id of ['cellar','barn']){assert.equal(byId[id].collider,'',id+': collision is not published as if it worked');assert.ok(!byId[id].modes.includes('explore'),id+': no Walk offered without collision');}
 await assert.rejects(fs.stat(path.join(output,'colliders/cellar/scene.voxel.json')),'half a collision is not published');
 await assert.rejects(fs.stat(path.join(output,'colliders/barn/floor.glb')),'an older collision is not published');
 await assert.rejects(fs.stat(path.join(output,'old place')));
 // The project: exactly as it was.
 assert.equal(await fs.readFile(path.join(folder,'config/tour.json'),'utf8'),tourJson,'the project file is unchanged');
 assert.equal(await fs.readFile(path.join(folder,'config/hosting.json'),'utf8'),hostingJson,'the hosting settings are unchanged');
 assert.ok((await fs.stat(path.join(folder,'colliders/barn/floor.glb'))).size>0);
 console.log('PASS: Publish anyway published the folder without the stale picture or the missing and older collisions, and left the project unchanged.',root);
}finally{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{});await app.close().catch(()=>{});}
