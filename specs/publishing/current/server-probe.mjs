// Evidence for specs/publishing/README.md section 2.8: what today's publisher does on the
// path "Publish to a local Git folder" + "Push published versions to GitHub" (a GitHub
// repository that is not a Pages site), and whether a server can follow that repository.
// Uses the real desktop modules; a local bare repository stands in for GitHub and a
// shallow clone of it stands in for the server.
//
//   node specs/publishing/current/server-probe.mjs
//
// Reads application code only; writes under the system temp folder.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
import {blankProject,newScene} from '../../../shared/project.mjs';import {radFixture} from '../../../tests/fixtures.mjs';
const require=createRequire(import.meta.url),gitTools=require('../../../desktop/git.cjs'),{publisher}=require('../../../desktop/site-publish.cjs');
const git=await gitTools.findGit();assert.ok(git,'Git is needed for this probe');const g=(root,...args)=>gitTools.runGit(git.executable,root,args).then(result=>result.output.trim());
const base=await fs.mkdtemp(path.join(os.tmpdir(),'server-probe-')),root=path.join(base,'project'),bare=path.join(base,'github.git'),cache=path.join(base,'cache'),dist=path.join(base,'runtime'),website=path.join(base,'website'),server=path.join(base,'server','var','www','tour'),launcher=path.join(base,'Launch Tour.exe');
await fs.mkdir(path.join(root,'config'),{recursive:true});await fs.mkdir(website);await fs.mkdir(path.dirname(server),{recursive:true});await fs.writeFile(launcher,'launcher');
const {rad,chunk}=radFixture('source.radc');await fs.writeFile(path.join(root,'source.rad'),rad);await fs.writeFile(path.join(root,'source.radc'),chunk);
const project=blankProject();project.title='Probe tour';project.scenes=[newScene('scene','Scene','source.rad')];project.startScene='scene';const hosting={assetBaseUrl:'./',sceneUrls:{}};
await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(project));await fs.writeFile(path.join(root,'config/hosting.json'),JSON.stringify(hosting));await g(null,'init','--bare',bare);
for(const folder of ['assets','.vite','licenses'])await fs.mkdir(path.join(dist,folder),{recursive:true});await fs.writeFile(path.join(dist,'index.html'),'<script type="module" src="./assets/viewer.js"></script>');await fs.writeFile(path.join(dist,'assets/viewer.js'),'// runtime');await fs.writeFile(path.join(dist,'licenses/LICENSE.txt'),'notice');await fs.writeFile(path.join(dist,'.vite/manifest.json'),JSON.stringify({'index.html':{file:'assets/viewer.js'}}));
const run=async(exe,folder,args,options)=>{if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:'https://github.com/tour-author/my-tour.git\n',error:''};if(args[0]==='remote'&&args[1]==='add')args=[...args.slice(0,3),bare];return gitTools.runGit(exe,folder,args,options);};
const calls=[];const client={authState:async()=>({available:true,authenticated:true,login:'tour-author'}),repository:async()=>{calls.push('repository');return {name:'tour-author/my-tour',url:'https://github.com/tour-author/my-tour',private:true,canPush:true,canManagePages:false};},pages:async()=>{calls.push('pages');return null;},enablePages:async()=>{calls.push('enablePages');return null;}};
const api=publisher({git,gh:{executable:process.execPath,version:'probe'},cache,dist,launcher,client,run});
const settings={mode:'local',pushToGithub:true,repository:'tour-author/my-tour',branch:'main'};
const publish=async title=>{const review=await api.prepare({root,project:{...project,title},hosting,sources:{},destination:website,...settings});return {review,result:await api.publish(review.id,{root})};};
const out={};

// 1. First publish on this path: no Pages, a private repository, branch main.
const first=await publish('Probe tour v1');
out['1 result']={status:first.result.status,url:first.result.url,branch:first.result.branch,'review says private':first.review.private,'website address in review':first.review.url};
out['1 GitHub calls made']=[...new Set(calls)];
out['1 files on GitHub']=(await g(bare,'ls-tree','-r','--name-only','main')).split('\n');
out['1 in the local folder but not on GitHub']=(await fs.readdir(website)).filter(name=>name!=='.git'&&!out['1 files on GitHub'].some(file=>file===name||file.startsWith(name+'/')));
out['1 what the project remembers']=JSON.parse(await fs.readFile(path.join(root,'.spark-tour-publish.json'),'utf8'));
out['1 version file the website carries']=JSON.parse(await g(bare,'show','main:config/site-publication.json'));out['1 version file the website carries'].files=out['1 version file the website carries'].files.length+' paths';

// 2. A server follows the repository: clone once without earlier versions, then pull.
await g(null,'clone','--depth','1','--branch','main',pathToFileURL(bare).href,server);
const title=async()=>JSON.parse(await fs.readFile(path.join(server,'config/tour.json'),'utf8')).title;
out['2 server after clone']={shows:await title(),versions:await g(server,'rev-list','--count','HEAD')};
await publish('Probe tour v2');
out['2 server before pull']={shows:await title()};
out['2 git pull --ff-only says']=(await g(server,'pull','--ff-only')).split('\n').slice(0,2).join(' / ');
out['2 server after pull']={shows:await title()};

// 3. Going back: there is no rollback in Studio today. Publishing older content again is an ordinary update the server can pull.
await publish('Probe tour v1');await g(server,'pull','--ff-only');
out['3 older content published again']={'server shows':await title(),'versions on GitHub':(await g(bare,'log','--format=%s','main')).split('\n')};

// 4. The server can tell which version it shows from a file it already serves.
out['4 version file on the server']=(({source,appVersion})=>({source,appVersion}))(JSON.parse(await fs.readFile(path.join(server,'config/site-publication.json'),'utf8')));
out['4 same as newest on GitHub']=JSON.stringify(JSON.parse(await fs.readFile(path.join(server,'config/site-publication.json'),'utf8')))===JSON.stringify(JSON.parse(await g(bare,'show','main:config/site-publication.json')));
const carried=JSON.parse(await fs.readFile(path.join(server,'config/site-publication.json'),'utf8'));out['4 it carries a publish time or a version number']=['publishedAt','revision'].some(key=>key in carried);

// 5. What the server folder exposes if it is served as it is.
out['5 the clone contains a .git folder']=(await fs.stat(path.join(server,'.git'))).isDirectory();

await api.dispose();console.log(JSON.stringify(out,null,1).replaceAll(base,'<tmp>'));await fs.rm(base,{recursive:true,force:true});
