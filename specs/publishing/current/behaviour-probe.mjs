// Evidence for specs/publishing/README.md: what today's publisher does when the
// website folder is missing, moved, or replaced by an empty folder on "another
// computer". Uses the real desktop modules with a local bare repository standing
// in for GitHub (the same substitution tests/publishing.test.mjs makes).
//
//   node specs/publishing/current/behaviour-probe.mjs
//
// Reads application code only; writes under the system temp folder.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {createRequire} from 'node:module';
import {blankProject,newScene} from '../../../shared/project.mjs';import {radFixture} from '../../../tests/fixtures.mjs';
const require=createRequire(import.meta.url),gitTools=require('../../../desktop/git.cjs'),{publisher,preferences}=require('../../../desktop/site-publish.cjs');
const git=await gitTools.findGit();assert.ok(git,'Git is needed for this probe');
const base=await fs.mkdtemp(path.join(os.tmpdir(),'publishing-probe-')),root=path.join(base,'project'),bare=path.join(base,'github.git'),cache=path.join(base,'cache'),dist=path.join(base,'runtime');
await fs.mkdir(path.join(root,'config'),{recursive:true});const {rad,chunk}=radFixture('source.radc');await fs.writeFile(path.join(root,'source.rad'),rad);await fs.writeFile(path.join(root,'source.radc'),chunk);
const project=blankProject();project.title='Probe tour';project.scenes=[newScene('scene','Scene','source.rad')];project.startScene='scene';const hosting={assetBaseUrl:'./',sceneUrls:{}};
await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(project));await fs.writeFile(path.join(root,'config/hosting.json'),JSON.stringify(hosting));await gitTools.runGit(git.executable,null,['init','--bare',bare]);
for(const folder of ['assets','.vite','licenses'])await fs.mkdir(path.join(dist,folder),{recursive:true});await fs.writeFile(path.join(dist,'index.html'),'<script type="module" src="./assets/viewer.js"></script>');await fs.writeFile(path.join(dist,'assets/viewer.js'),'// runtime');await fs.writeFile(path.join(dist,'licenses/LICENSE.txt'),'notice');await fs.writeFile(path.join(dist,'.vite/manifest.json'),JSON.stringify({'index.html':{file:'assets/viewer.js'}}));
const run=async(exe,folder,args,options)=>{if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:'https://github.com/tour-author/my-tour.git\n',error:''};if(args[0]==='remote'&&args[1]==='add')args=[...args.slice(0,3),bare];return gitTools.runGit(exe,folder,args,options);};
let page=null;const client={authState:async()=>({available:true,authenticated:true,login:'tour-author'}),repository:async()=>({name:'tour-author/my-tour',url:'https://github.com/tour-author/my-tour',private:false,canPush:true,canManagePages:true}),pages:async()=>page,enablePages:async(_r,branch)=>{page={source:{branch,path:'/'},build_type:'legacy',html_url:'https://tour-author.github.io/my-tour/',status:'queued'};return page;}};
const api=publisher({git,gh:{executable:process.execPath,version:'probe'},cache,dist,launcher:'',client,run});
const github={mode:'github',repository:'tour-author/my-tour',branch:'gh-pages'};
const publish=async(destination,title,settings=github)=>{const review=await api.prepare({root,project:{...project,title},hosting,sources:{},destination,...settings});return api.publish(review.id,{root});};
const attempt=async fn=>{try{await fn();return 'no error';}catch(error){return String(error.message).split('\n')[0];}};
const remoteLog=async()=>(await gitTools.runGit(git.executable,bare,['log','--format=%h %s','gh-pages'])).output.trim().split('\n');
const out={};

// 1. First publish from "computer A".
const first=path.join(base,'website A');await fs.mkdir(first);const a=await publish(first,'Probe tour v1');
out['1 first publish']={status:a.status,remote:await remoteLog()};
out['1 stored association']=JSON.parse(await fs.readFile(path.join(root,'.spark-tour-publish.json'),'utf8'));

// 2. The website folder no longer exists (deleted, or the project was copied to a computer without it).
const gone=path.join(base,'not here','website');
out['2 folder missing: prepare says']=await attempt(()=>api.prepare({root,project,hosting,sources:{},destination:gone,...github}));
out['2 folder missing: saved preference still accepted']=preferences({...out['1 stored association'],destination:gone}).destination===gone;

// 3. The website folder was moved. Choosing it again continues the same history.
const moved=path.join(base,'website moved');await fs.rename(first,moved);const b=await publish(moved,'Probe tour v2');
out['3 moved folder re-chosen']={status:b.status,remote:await remoteLog()};

// 4. A new computer: an empty folder plus the same online repository.
const fresh=path.join(base,'website on computer B');await fs.mkdir(fresh);const c=await publish(fresh,'Probe tour v3');
out['4 empty folder + existing repository']={status:c.status,remote:await remoteLog(),localHistory:(await gitTools.runGit(git.executable,fresh,['rev-list','--count','HEAD'])).output.trim()+' versions in the new folder'};

// 5. Back on computer A, whose folder is now behind the online copy.
out['5 remote is ahead: prepare says']=await attempt(()=>api.prepare({root,project:{...project,title:'Probe tour v4'},hosting,sources:{},destination:moved,...github}));

// 6. A folder that holds something else.
const other=path.join(base,'documents');await fs.mkdir(other);await fs.writeFile(path.join(other,'notes.txt'),'mine');
out['6 unrelated folder: prepare says']=await attempt(()=>api.prepare({root,project,hosting,sources:{},destination:other,...github}));

// 7. A local-only website moved to a new computer as an empty folder starts again from nothing.
const localA=path.join(base,'local A'),localB=path.join(base,'local B');await fs.mkdir(localA);await fs.mkdir(localB);const local={mode:'local',branch:'main'};
await publish(localA,'Local v1',local);await publish(localB,'Local v2',local);
out['7 local-only, new empty folder']=(await gitTools.runGit(git.executable,localB,['rev-list','--count','HEAD'])).output.trim()+' version (earlier history is only in the old folder)';

// 8. The untracked export cannot update a folder it wrote earlier.
const {exportTour}=require('../../../desktop/export.cjs'),exported=path.join(base,'export');await fs.mkdir(exported);
const once=()=>exportTour({project,hosting,projectRoot:root,sources:{},destination:exported,dist,launcher:'',websiteOnly:true});await once();
out['8 export into the same folder again says']=await attempt(once);

await api.dispose();console.log(JSON.stringify(out,null,1).replaceAll(base,'<tmp>'));await fs.rm(base,{recursive:true,force:true});
