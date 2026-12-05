const {app,BrowserWindow,dialog,ipcMain,shell}=require('electron');const fs=require('node:fs/promises');const path=require('node:path');const crypto=require('node:crypto');const {startServer,contained}=require('./server.cjs');const {exportTour,sourcePath,atomicJson,radMeta}=require('./export.cjs');
const {assetReference,localReference}=require('./asset-paths.cjs');const {ImportActivity}=require('./import-activity.cjs');const {radCompanion}=require('./export.cjs');
const {SourceRegistry}=require('./source-registry.cjs');
const assetFiles=require('./asset-files.cjs');
// Preserve the original profile and Chromium storage when the display name changes.
const profileRoot=process.env.SPARK_TEST==='1'&&process.env.SPARK_TEST_PROFILE?path.resolve(process.env.SPARK_TEST_PROFILE):path.join(app.getPath('appData'),'spark-tour-studio');
const syncFs=require('node:fs');syncFs.mkdirSync(profileRoot,{recursive:true});
app.setPath('userData',profileRoot);app.setPath('sessionData',profileRoot);app.setName('3DGS Perspectives Studio');
const diagnosticRoot=path.join(app.getPath('userData'),'diagnostics');
syncFs.mkdirSync(diagnosticRoot,{recursive:true});
app.setPath('crashDumps',path.join(diagnosticRoot,'crashes'));
require('electron').crashReporter.start({uploadToServer:false});
function diagnostic(event,details){try{syncFs.appendFileSync(path.join(diagnosticRoot,'events.jsonl'),JSON.stringify({time:new Date().toISOString(),version:app.getVersion(),event,...details})+'\n');}catch{}}
app.on('child-process-gone',(_event,details)=>diagnostic('child-process-gone',details));
process.on('uncaughtExceptionMonitor',error=>diagnostic('main-error',{message:error.message,stack:error.stack}));
let win,server,projectRoot='',sources={},base='';const collisionLogs=new Map();let busy=false,historyBusy=false,historyIdle=Promise.resolve();let conversion;let imports;let sourceWrites=Promise.resolve(),recoveryWrites=Promise.resolve();
const resourceImports=new ImportActivity(()=>({root:projectRoot,sources}));
const sourceRegistry=new SourceRegistry((root,data)=>atomicJson(path.join(root,'.sources.json'),data));
function writeRecovery(root,data){const write=recoveryWrites.catch(()=>{}).then(()=>atomicJson(path.join(root,'autosave.json'),data));recoveryWrites=write;return write;}
async function clearRecovery(root){await recoveryWrites.catch(()=>{});await fs.rm(path.join(root,'autosave.json'),{force:true});}
function persistSources(root=projectRoot,sourceMap=sources){sourceWrites=sourceRegistry.persist(root,sourceMap);return sourceWrites;}
async function registerSource(owner,info,filename,prefix='imports/'+crypto.randomUUID()){owner.assertCurrent();const reference=prefix+'/'+assetReference(filename),prior=owner.sources[prefix];owner.sources[prefix]=info;try{await persistSources(owner.root,owner.sources);owner.assertCurrent();return reference;}catch(error){sourceWrites=sourceRegistry.rollback(owner.root,owner.sources,prefix,info,prior);await sourceWrites.catch(failure=>diagnostic('source-registration-rollback-error',{message:String(failure)}));throw error;}}
function requireIdleImports(){if(imports?.hasWork()||imports?.active)throw Error("Finish or cancel scene imports first.");}
const {convertPly}=require('./converter.cjs');
const {convertPlyToSogs,conversionOptions}=require('./sogs-converter.cjs');
const {copyProject}=require('./project-copy.cjs');
const {sogFiles,sceneBounds,describeArchive,describeModel}=require('./sogs.cjs');
const {extractSogZip,isZip}=require('./sogs-zip.cjs');
const sogsTools=app.isPackaged?path.join(process.resourcesPath,'sogs-tools'):path.join(__dirname,'..','sogs-tools');
const dist=app.isPackaged?path.join(process.resourcesPath,'viewer'):path.join(__dirname,'..','dist');
const sceneImportFilters={
 ply:{name:'Gaussian splat PLY',extensions:['ply']},
 sog:{name:'Single-file SOG',extensions:['sog']},
 sogs:{name:'SOG, Streamed SOG or its downloaded zip',extensions:['sog','json','zip']}
};
async function read(file,fallback){try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}}
function closeCollisionLogs(type,message){for(const [id,log]of collisionLogs)void log.append({type,message}).catch(error=>diagnostic('collision-log-error',{message:String(error)})).finally(()=>collisionLogs.delete(id));}
async function snapshot(project,hosting){let recovery;try{const {parseRecovery}=await import('../shared/recovery.mjs');recovery=parseRecovery(await read(path.join(projectRoot,'autosave.json'),undefined),hosting);}catch(e){diagnostic('recovery-invalid',{message:String(e)});}return {project,hosting,base:base+'project/',path:projectRoot,recovery};}
async function folder(title,defaultPath){return (await dialog.showOpenDialog(win,{title,...(defaultPath?{defaultPath}:{}),properties:['openDirectory','createDirectory']})).filePaths[0];}
// Recent projects (issue #40): Studio's own list in its user data folder; see desktop/recent-projects.cjs.
const recent=require('./recent-projects.cjs').recentProjects({userData:app.getPath('userData'),atomicJson});
const rememberRecent=(dir,project,how='remember')=>recent[how](dir,project.title).catch(error=>diagnostic('recent-projects-error',{message:String(error)}));
let githubLogin,publication;
// While a publish runs, the publishing channels refuse with the publish run's own wording (V13, issue #38).
const {WAIT_FOR_PUBLISH}=require('./publish-run.cjs');let publishing=()=>false;
function handle(name,fn){ipcMain.handle(name,async(event,...args)=>{if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)throw Error('Invalid editor caller.');if(busy&&!['project:autosave','conversion:cancel','imports:get','imports:action','github:cancel-login','github:device-page','github:copy-code','github:state','publish:stop','asset:collision-log','asset:facts','asset:reveal'].includes(name))throw Error(publishing()&&name.startsWith('publish:')?WAIT_FOR_PUBLISH:'Another operation is already running.');return fn(...args);});}
app.whenReady().then(async()=>{
 const model=await import('../shared/project.mjs');
 const {frameStartingView}=await import('../shared/scene-view.mjs');
 const {createRecovery}=await import('../shared/recovery.mjs');
 imports=new (require('./import-queue.cjs').ImportQueue)((input,progress,id)=>{
  let cancelled=false,task,sceneFile;const owner=resourceImports.capture({projectOnly:true});if(input.root!==owner.root)throw Error('The import belongs to a different project.');
  if(input.kind==='ply')task=convertPlyToSogs({source:input.source,projectRoot:input.root,tools:sogsTools,...input.options,progress});
  else if(input.kind==='sog'||input.kind==='sogs'){
   const abort=new AbortController(),archiveOnly=input.kind==='sog';
   task={cancel:()=>{cancelled=true;abort.abort();},promise:(async()=>{
    const registrationOwner={...owner,assertCurrent:()=>{owner.assertCurrent();if(cancelled)throw Error('Cancelled');}};
    let graph,ref,kept='';
    if(!archiveOnly&&isZip(input.source)){
     // A downloaded zip is extracted into the project and imported from there.
     progress('Opening the zip…');
     const extracted=await extractSogZip({source:input.source,projectRoot:input.root,signal:abort.signal,progress});
     try{registrationOwner.assertCurrent();}catch(error){await extracted.discard();throw error;}
     ({graph,reference:ref}=extracted);sceneFile=path.join(input.root,...localReference(ref).path.split('/'));
     if(extracted.license)kept=` Kept the zip's ${extracted.license} (the scene's title, author, source and license) with it in ${extracted.folder}.`;
    }else{
     progress(archiveOnly?'Checking the SOG archive and its embedded textures…':'Checking SOG metadata and companion textures…');
     graph=await sogFiles(input.source,{signal:abort.signal,archiveOnly});
     ref=await registerSource(registrationOwner,{dir:path.dirname(input.source),kind:'sogs'},path.basename(input.source),'imports/'+id);sceneFile=input.source;
    }
    if(graph.bytes!==undefined)progress(describeArchive(graph)+kept);
    else if(graph.format==='sog-lod')progress(`Validated ${graph.lodLevels} detail levels and their companion files${describeModel(graph.model)}.${kept}`);
    else progress(`Validated SOG metadata and its companion textures${describeModel(graph.model)}.${kept}`);
    return ref;
   })()};
  }
  // Kept for future Radix RAD parity, but no new RAD job can be queued below.
  else task={cancel:()=>{cancelled=true;},promise:(async()=>{progress('Checking RAD and companion chunks\u2026');const meta=await radMeta(input.source);const dir=path.dirname(input.source);for(const chunk of meta.chunks){const file=chunk.filename?(await radCompanion(input.source,chunk.filename)).source:input.source;const stat=await fs.stat(file);if(stat.size<chunk.offset+chunk.bytes)throw Error('Incomplete RAD chunk: '+path.basename(file));}if(cancelled)throw Error('Cancelled');const registrationOwner={...owner,assertCurrent:()=>{owner.assertCurrent();if(cancelled)throw Error('Cancelled');}};return registerSource(registrationOwner,{dir,kind:'rad'},path.basename(input.source),'imports/'+id);})()};
  return {cancel:()=>{cancelled=true;task.cancel();},promise:task.promise.then(async ref=>{
   owner.assertCurrent();
   if(input.objectTarget)return {source:ref};
   // The first view is chosen from the scene's own bounds (issue #43). A
   // replacement carries it too; the editor only uses it where the scene still
   // has the untouched generic starting view.
   const scene=model.newScene(input.replaceSceneId||id,input.name,ref);
   if(input.kind!=='rad'){
    const file=sceneFile||path.join(input.root,...localReference(ref).path.split('/'));
    const bounds=await sceneBounds(file).catch(error=>{diagnostic('scene-bounds-error',{message:String(error)});return undefined;});
    owner.assertCurrent();if(cancelled)throw Error('Cancelled');
    frameStartingView(scene,bounds);
   }
   return scene;
  })};
 },state=>{if(win&&!win.isDestroyed())win.webContents.send('import-queue',state);});
 handle('imports:get',()=>imports.snapshot());
 handle('imports:action',(action,id)=>{if(!['pause','resume','cancel','retry','dismiss','clear','ack','discard'].includes(action))throw Error('Invalid import action.');if(busy&&['resume','retry'].includes(action))throw Error('Another operation is already running.');return imports.action(action,id);});
 handle('imports:choose',(kind,options,objectTarget)=>resourceImports.run(async owner=>{
  if(!owner.root)throw Error('Create or open a project first.');
  if(kind==='rad')throw Error('RAD import is disabled in this Radix preview. Choose a SOG scene or convert a PLY.');
  if(!Object.hasOwn(sceneImportFilters,kind))throw Error('Invalid scene type.');
  const filter=sceneImportFilters[kind],settings=kind==='ply'?conversionOptions(options):{};
  if(objectTarget!==undefined){
   if(kind!=='ply'||settings.format!=='single'||!objectTarget||
      ![objectTarget.sceneId,objectTarget.bubbleId,objectTarget.pageId].every(id=>typeof id==='string'&&id.length>0&&id.length<=128)||
      typeof objectTarget.expectedSource!=='string'||objectTarget.expectedSource.length>8192)throw Error('Invalid object import target.');
   const checkTarget=()=>{
    if(imports.jobs.some(job=>job.objectTarget?.pageId===objectTarget.pageId&&(['queued','running'].includes(job.state)||job.state==='completed'&&!job.acknowledged)))throw Error('This object already has a conversion queued.');
   };
   checkTarget();
   const {filePaths}=await dialog.showOpenDialog(win,{title:'Choose a splat PLY for the object inspector',properties:['openFile'],filters:[filter]});
   owner.assertCurrent();
   if(!filePaths.length)return imports.snapshot();
   checkTarget();
   const source=filePaths[0];
   return imports.enqueue([{source,root:owner.root,kind,name:path.basename(source,path.extname(source)),options:settings,objectTarget}]);
  }
  const result=await dialog.showOpenDialog(win,{title:`Queue ${filter.name} scenes`,properties:['openFile','multiSelections'],filters:[filter]});
  owner.assertCurrent();if(!result.filePaths.length)return imports.snapshot();
  return imports.enqueue(result.filePaths.map(source=>({source,root:owner.root,kind,name:kind==='sogs'&&['meta.json','lod-meta.json'].includes(path.basename(source).toLowerCase())?path.basename(path.dirname(source)):path.basename(source,path.extname(source)),options:settings})));
 }));
 handle('imports:replace-scene',(scene,options={})=>resourceImports.run(async owner=>{
  if(!owner.root)throw Error('Create or open a project first.');
  if(!scene||typeof scene.id!=='string'||!scene.id||!/^[-\w]+$/.test(scene.id)||scene.id.length>128||typeof scene.name!=='string'||scene.name.length>1000||typeof scene.source!=='string'||scene.source.length>8192)throw Error('Invalid scene replacement.');
  const kind=options.kind||'ply';if(!Object.hasOwn(sceneImportFilters,kind))throw Error('Choose SOG or PLY to replace this scene.');
  const settings=kind==='ply'?conversionOptions(options):{};
  const checkReplacement=()=>{if(imports.jobs.some(j=>j.replaceSceneId===scene.id&&(['queued','running'].includes(j.state)||j.state==='completed'&&!j.acknowledged)))throw Error('This scene already has a re-import queued.');};
  checkReplacement();
  const result=await dialog.showOpenDialog(win,{title:'Replace splat for '+scene.name,properties:['openFile'],filters:[sceneImportFilters[kind]]});
  owner.assertCurrent();const source=result.filePaths[0];if(!source)return imports.snapshot();checkReplacement();
  return imports.enqueue([{source,root:owner.root,kind,name:scene.name,replaceSceneId:scene.id,expectedSource:scene.source,options:settings}]);
 }));
const running=await startServer({root:dist,resolve:name=>{if(name.startsWith('project/')){if(!projectRoot)return false;const rel=name.slice(8);for(const [prefix,info] of Object.entries(sources))if(rel.startsWith(prefix+'/'))return {root:info.dir,relative:rel.slice(prefix.length+1)};return {root:projectRoot,relative:rel};}}});server=running.server;base=running.url;
 win=new BrowserWindow({icon:path.join(__dirname,'..','assets','studio-icon.png'),show:process.env.SPARK_TEST!=='1',width:1550,height:1000,minWidth:1050,minHeight:700,backgroundColor:'#101c24',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});win.webContents.on('render-process-gone',(_event,details)=>{resourceImports.invalidate();diagnostic('renderer-gone',details);closeCollisionLogs('error','Editor renderer stopped: '+details.reason);});win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:/.test(url))void shell.openExternal(url);return {action:'deny'};});require('./close.cjs').attachClose({win,dialog,model,getRoot:()=>projectRoot,getSources:()=>sources,saveSources:persistSources,clearRecovery,isHistoryBusy:()=>historyBusy,waitForHistory:()=>historyIdle,isResourceBusy:()=>resourceImports.pending>0,waitForResources:()=>resourceImports.wait(),cancelResources:()=>resourceImports.invalidate(),isBusy:()=>busy||imports.hasWork()||!!imports.active,cancelJob:async()=>{githubLogin?.cancel();conversion?.cancel();imports.cancelAll();busy=false;}});win.webContents.on('did-start-navigation',details=>{if(details.isMainFrame&&!details.isSameDocument)resourceImports.invalidate();});win.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith(base+'editor.html'))event.preventDefault();});
 handle('project:new',async()=>{requireIdleImports();const dir=await folder('Choose an empty project folder');if(!dir)return null;if((await fs.readdir(dir)).length)throw Error('Choose an empty folder for a new project.');imports.action("reset");await publication?.dispose();resourceImports.projectChanged();projectRoot=dir;sources={};sourceRegistry.accept(projectRoot,sources);const p=model.newTourProject(),h={assetBaseUrl:'./',sceneUrls:{}};await atomicJson(path.join(dir,'config','tour.json'),p);await atomicJson(path.join(dir,'config','hosting.json'),h);await rememberRecent(dir,p);return snapshot(p,h);});
 const openProjectAt=async dir=>{const p=model.ProjectSchema.parse(await read(path.join(dir,'config','tour.json'),null));const h=model.HostingSchema.parse(await read(path.join(dir,'config','hosting.json'),{}));imports.action('reset');await publication?.dispose();const openedSources=await read(path.join(dir,'.sources.json'),{});resourceImports.projectChanged();projectRoot=dir;sources=openedSources;sourceRegistry.accept(projectRoot,sources);await rememberRecent(dir,p);return snapshot(p,h);};
 handle('project:open',async()=>{requireIdleImports();const dir=await folder('Open a 3DGS Perspectives Studio project or export',await recent.startFolder().catch(()=>undefined));if(!dir)return null;return openProjectAt(dir);});
 // Recent projects (issue #40): only a folder on Studio's own list opens here, through the same steps as Open project.
 handle('project:open-recent',async dir=>{requireIdleImports();const entry=await recent.find(dir);if(!entry)throw Error('This project is not in the recent projects list.');if(entry.missing)throw Error('This project folder or its tour file is no longer there.');return openProjectAt(entry.path);});
 handle('recent:list',()=>recent.list());
 handle('recent:forget',async dir=>{await recent.forget(dir);return recent.list();});
 handle('project:reveal',async()=>{if(!projectRoot)throw Error('Open a tour project first.');const error=await shell.openPath(projectRoot);if(error)throw Error(error);});
 handle('project:save',async(p,h,as)=>{if(resourceImports.pending)throw Error('Finish importing assets before saving the project.');p=model.ProjectSchema.parse(p);h=model.HostingSchema.parse(h);if(!projectRoot)throw Error('Create or open a project first.');if(as){requireIdleImports();const dir=await folder('Save project copy into an empty folder');if(!dir)return null;if(contained(projectRoot,dir)||contained(dir,projectRoot))throw Error('Choose a separate folder.');if((await fs.readdir(dir)).length)throw Error('Choose an empty folder.');await copyProject(projectRoot,dir,{skip:async(file,stat)=>path.basename(file)==='.git'&&stat.isFile(),progress:text=>{if(!win.isDestroyed())win.webContents.send('progress',text);}});await publication?.dispose();resourceImports.projectChanged();projectRoot=dir;sources=structuredClone(sources);sourceRegistry.accept(projectRoot,sources);}await atomicJson(path.join(projectRoot,'config','tour.json'),p);await atomicJson(path.join(projectRoot,'config','hosting.json'),h);await persistSources();await clearRecovery(projectRoot);await rememberRecent(projectRoot,p,as?'remember':'rename');return snapshot(p,h);});
 handle('project:autosave',async(p,h)=>{const root=projectRoot;if(root&&!historyBusy)await writeRecovery(root,createRecovery(p,h===undefined?await read(path.join(root,'config/hosting.json'),{}):h));});
 const gitTools=require('./git.cjs'),gitPreferences=path.join(app.getPath('userData'),'git-settings.json');let gitRuntime;
 const getGit=async()=>{if(gitRuntime)return gitRuntime;const settings=await read(gitPreferences,{});try{gitRuntime=await gitTools.findGit(settings.executable);}catch{gitRuntime=await gitTools.findGit();}return gitRuntime;};
 const historyTask=async fn=>{if(!projectRoot)throw Error('Open a tour project first.');requireIdleImports();busy=true;historyBusy=true;let idle;historyIdle=new Promise(resolve=>{idle=resolve;});try{await sourceWrites;await recoveryWrites;return await fn({root:projectRoot,git:await getGit(),sources,progress:text=>win.webContents.send('progress',text)});}finally{try{sources=await read(path.join(projectRoot,'.sources.json'),sources);sourceRegistry.accept(projectRoot,sources);}finally{historyBusy=false;busy=false;idle();}}};
 handle('history:state',async()=>{if(!projectRoot)throw Error('Open a tour project first.');return gitTools.gitState({root:projectRoot,git:await getGit()});});
 handle('history:choose-git',async()=>{const result=await dialog.showOpenDialog(win,{title:'Select an installed Git executable',properties:['openFile'],filters:[{name:'Git executable',extensions:['exe']}]});if(result.canceled||!result.filePaths[0])return null;const git=await gitTools.findGit(result.filePaths[0]);await atomicJson(gitPreferences,{executable:git.executable});gitRuntime=git;return gitTools.gitState({root:projectRoot,git});});
 handle('history:enable',author=>historyTask(options=>gitTools.enableHistory({...options,author})));
 handle('history:disable',()=>historyTask(options=>gitTools.disableHistory(options)));
 handle('history:author',author=>historyTask(async({root,git})=>{if(!git)throw Error('Git is not installed.');await gitTools.setAuthor(git.executable,root,author);return gitTools.gitState({root,git});}));
 handle('history:save',(p,h,message)=>historyTask(async options=>{const project=model.ProjectSchema.parse(p),hosting=model.HostingSchema.parse(h);const result=await gitTools.saveVersion({...options,project,hosting,message});sources=result.sources;sourceRegistry.accept(projectRoot,sources);await clearRecovery(projectRoot);return {snapshot:await snapshot(project,hosting),state:await gitTools.gitState(options),created:!!result.id};}));
 handle('history:restore',(p,h,id)=>historyTask(async options=>{const project=model.ProjectSchema.parse(p),hosting=model.HostingSchema.parse(h);const result=await gitTools.restoreVersion({...options,project,hosting,id});resourceImports.projectChanged();sources=result.sources;sourceRegistry.accept(projectRoot,sources);imports.action('reset');await clearRecovery(projectRoot);return {snapshot:await snapshot(result.project,result.hosting),state:await gitTools.gitState(options),created:!!result.id};}));
 handle('history:review',id=>historyTask(options=>gitTools.reviewVersion({...options,id})));
 handle('history:remote',remote=>historyTask(options=>gitTools.setupRemote({...options,name:remote?.name,url:remote?.url,replace:remote?.replace===true})));
 const githubTools=require('./github.cjs');let ghRuntime,device;
 const getGh=async()=>ghRuntime||await githubTools.findGh(path.join(app.isPackaged?process.resourcesPath:path.join(__dirname,'..'),'github-tools','gh.exe')).then(value=>(ghRuntime=value));
 const publicationFolders=new Set();
 const getPublisher=async()=>{const git=await getGit(),gh=await getGh();if(!git)throw Error('Install or select Git first.');if(publication&&publication.gitPath!==git.executable){await publication.dispose();publication=undefined;}if(!publication){publication=require('./site-publish.cjs').publisher({git,gh,dist,launcher:app.isPackaged?path.join(process.resourcesPath,'Launch Tour.exe'):path.join(__dirname,'..','launcher','Launch Tour.exe'),appVersion:app.getVersion(),cache:path.join(app.getPath('userData'),'site-staging')});publication.gitPath=git.executable;}return publication;};
 handle('github:state',async()=>{const gh=await getGh(),auth=gh?await githubTools.client(gh).authState({signal:AbortSignal.timeout(25000)}).catch(error=>({available:true,authenticated:false,login:'',state:error.code==='ETIMEDOUT'||error.code==='ABORT_ERR'?'unreachable':'check-failed',technical:githubTools.redact(String(error.message||error))})):{available:false,authenticated:false,login:'',state:'tool-missing'};let saved={};try{saved=projectRoot?await read(path.join(projectRoot,'.spark-tour-publish.json'),{}):{};}catch(error){diagnostic('publication-preferences-invalid',{message:String(error)});}return {...auth,publication:require('./site-publish.cjs').preferences(saved)};});
 handle('github:login',async()=>{if(githubLogin)throw Error('GitHub sign-in is already running.');busy=true;device=undefined;try{githubLogin=githubTools.login(await getGh(),{onDevice:value=>{device=value;if(!win.isDestroyed())win.webContents.send('github-device',value);},openExternal:url=>shell.openExternal(url)});return await githubLogin.promise;}finally{githubLogin=undefined;device=undefined;busy=false;}});
 handle('github:cancel-login',()=>githubLogin?.cancel());handle('github:device-page',()=>shell.openExternal('https://github.com/login/device'));handle('github:copy-code',()=>{if(device)require('electron').clipboard.writeText(device.code);});
 handle('github:logout',()=>historyTask(async()=>{const gh=await getGh(),state=await githubTools.client(gh).authState();if(state.authenticated)await githubTools.runGh(gh.executable,['auth','logout','--hostname','github.com','--user',state.login]);return githubTools.client(gh).authState();}));
 handle('github:create',settings=>historyTask(async options=>{const gh=await getGh();const info=await githubTools.client(gh).createRepository({owner:settings?.owner,name:settings?.name,visibility:settings?.visibility});let state=await gitTools.gitState(options);if(state.enabled&&settings?.target!=='website'){let name='origin',i=1;while(state.remotes.some(r=>r.name===name))name=i++===1?'github':'github-'+i;state=await gitTools.setupRemote({...options,name,url:info.cloneUrl});}return {repository:info,state};}));
 handle('history:push',remote=>historyTask(async options=>require('./git-network.cjs').pushVersions({...options,gh:await getGh(),remote})));
 handle('site:folder',async()=>{const destination=await folder('Choose an empty folder or an existing published website');if(destination)publicationFolders.add(path.resolve(destination));return destination;});
 
 handle('site:open-folder',async destination=>{const saved=require('./site-publish.cjs').preferences(await read(path.join(projectRoot,'.spark-tour-publish.json'),{}));if(!publicationFolders.has(path.resolve(destination||''))&&saved.destination!==destination)throw Error('Choose the publishing folder first.');await shell.openPath(destination);});

 
 
 const findRecordedLocal=async(root,git)=>(await require('./publish-record.cjs').findFolder({projectRoot:root,place:'local',userData:app.getPath('userData'),git})).folder;
 handle('publish:open-local',async()=>{if(!projectRoot)throw Error('Open a tour project first.');const location=await findRecordedLocal(projectRoot,await getGit());if(!location)throw Error('Choose a publishing folder first.');return shell.openPath(location);});
 const folderRecovery=require('./publish-folder.cjs'),publishRecords=require('./publish-record.cjs');
 let foundPublishFolder,plannedPublishMove,inspectedPublishTour;
 const recoveryContext=async (root,git,destination)=>{if(!['local','github'].includes(destination))throw Error('Choose a publishing destination first.');const record=(await publishRecords.readRecord(root)).places[destination];return {projectRoot:root,userData:app.getPath('userData'),git,destination,record};};
 const recoveryError=error=>({ok:false,message:githubTools.redact(String(error.message||error)).slice(0,350),code:error.publishCode||'no-answer',...(!error.publishCode&&githubTools.unreachable(error.message||error)?{unreachable:true}:{}),...(error.values&&typeof error.values==='object'?{values:Object.fromEntries(Object.entries(error.values).map(([k,v])=>[k,String(v).slice(0,200)]))}:{}),...(error.technical||!error.publishCode?{technical:githubTools.redact(String(error.technical||error.message||error)).slice(-1500)}:{})});
 handle('publish:find-folder',destination=>historyTask(async({root,git})=>{
  foundPublishFolder=undefined;
  const choice=await folder('Find the website folder');
  if(!choice)return {ok:false,reason:'cancelled'};
  try{
   const ctx=await recoveryContext(root,git,destination);
   const result=await folderRecovery.checkFolder(choice,{...ctx,requireGit:destination==='github'});
   foundPublishFolder={root,destination,folder:result.folder};
   return {ok:true,...result};
  }catch(error){return {...recoveryError(error),reason:'unreadable',...(error.reason?{why:error.reason}:{}),...(typeof error.folder==='string'?{folder:error.folder}:{})};}
 }));
 handle('publish:use-folder',(destination,choice)=>historyTask(async({root,git})=>{
  if(foundPublishFolder?.root!==root||foundPublishFolder?.destination!==destination||foundPublishFolder?.folder!==choice)throw Error('Find the website folder first.');
  const ctx=await recoveryContext(root,git,destination);
  const result=await folderRecovery.useFolder(choice,ctx);
  foundPublishFolder=undefined;publicationFolders.add(path.resolve(result.folder));return result;
 }));
 handle('publish:plan-move',()=>historyTask(async({root,git})=>{
  plannedPublishMove=undefined;
  const choice=await folder('Choose an empty folder for the website');
  if(!choice)return null;
  try{
   const ctx=await recoveryContext(root,git,'github'),{folder:source}=await publishRecords.findFolder({...ctx,place:'github'});
   if(!source)throw Error('Find the current website folder first.');
   const plan=await folderRecovery.planMove({...ctx,source,target:choice});
   plannedPublishMove={root,source,target:plan.to,siteId:plan.from.siteId};
   return {ok:true,from:source,to:plan.to,neededBytes:plan.required,freeBytes:plan.free};
  }catch(error){return {...recoveryError(error),from:'',to:choice,neededBytes:0,freeBytes:0};}
 }));
 handle('publish:move',target=>historyTask(async({root,git})=>{
  if(plannedPublishMove?.root!==root||plannedPublishMove.target!==target)throw Error('Review the move before continuing.');
  const ctx=await recoveryContext(root,git,'github');
  if(ctx.record?.siteId!==plannedPublishMove.siteId)throw Error('The publication changed; review the move again.');
  const result=await folderRecovery.move({...ctx,source:plannedPublishMove.source,target});
  plannedPublishMove=undefined;publicationFolders.add(path.resolve(result.folder));publicationFolders.add(path.resolve(result.oldFolder));
  return {from:result.oldFolder,to:result.folder};
 }));
 // GitHub (publishing E) inspects first and connects second; Cloudflare (K39) goes through its own destination.
 // Issue #47: Find says how the open project relates to the published tour (same, empty, different); the choice that
 // follows must fit it. "open-here" and "open-new" make the published tour the open project and return it to the editor.
 handle('publish:attach',async(address,connect,destination,options={})=>{
  if(destination==='cloudflare')return attachCloudflare(address,connect);
  const result=await historyTask(async({root,git})=>{
   const gh=await getGh(),adapter=require('./publish-methods/github.cjs').githubMethod({git,gh,client:gh?githubTools.client(gh):undefined,userData:app.getPath('userData')});
   const recover=require('./publish-recover.cjs');
   try{
    if(connect!==true){
     inspectedPublishTour=undefined;
     const ctx=await recoveryContext(root,git,'github');
     const plan=await adapter.inspectAttach({address,place:ctx.record,signal:AbortSignal.timeout(25000)});
     let project=null,hosting=null;try{project=model.ProjectSchema.parse(options?.project);hosting=model.HostingSchema.parse(options?.hosting);}catch{}
     const relation=await recover.relationTo({root,project,hosting,sources,plan});
     inspectedPublishTour={root,address,plan,relation};return {ok:true,...plan,relation,projectTitle:String(project?.title||'').slice(0,120)};
    }
    if(inspectedPublishTour?.root!==root||inspectedPublishTour.address!==address)throw Error('Find the published tour first.');
    const how=String(options?.how||'connect'),{relation}=inspectedPublishTour;
    if(!recover.allowed(relation,how))throw Error(relation==='different'?'This project is a different tour. Open the downloaded tour, or choose to connect this project anyway.':'Find the published tour again before connecting.');
    const target=how==='open-new'?await recover.newProjectFolder(root,inspectedPublishTour.plan.title):root;
    const result=await adapter.attach({root:target,address,confirm:inspectedPublishTour.plan,bring:how==='open-here'||how==='open-new',clearRecovery:how==='open-here'?clearRecovery:undefined,signal:AbortSignal.timeout(900000)});
    if(result.needsConfirmation)throw Error('The published tour changed. Find it again before connecting.');
    inspectedPublishTour=undefined;publicationFolders.add(path.resolve(result.folder));
    return {ok:true,...result};
   }catch(error){return recoveryError(error);}
  });
  // The recovered tour is now the open project, by the same steps as Open project.
  if(result?.ok&&result.projectRoot)return {...result,snapshot:await openProjectAt(result.projectRoot)};
  return result;
 });
 handle('publish:open-website',()=>historyTask(async({root,git})=>{
  const {folder:source}=await publishRecords.findFolder({projectRoot:root,place:'github',userData:app.getPath('userData'),git});
  if(!source)throw Error('Find the website folder first.');return shell.openPath(source);
 }));

 let publishRun;publishing=()=>!!publishRun;
 const makePublishRun=async git=>{const gh=await getGh();return require('./publish-run.cjs').createPublishRun({git,gh,client:gh?githubTools.client(gh):undefined,publisher:git&&gh?await getPublisher():undefined,documents:app.getPath('documents'),userData:app.getPath('userData'),dist,launcher:app.isPackaged?path.join(process.resourcesPath,'Launch Tour.exe'):path.join(__dirname,'..','launcher','Launch Tour.exe'),cache:path.join(app.getPath('userData'),'local-publishing'),appVersion:app.getVersion(),cloudflare:cloudflareOptions()});};
 // ---- Cloudflare connection (CF2 wired to CF7) begin ----
 // One credential store (Electron safeStorage) and one connection for the app. The token exists only inside desktop/cloudflare/connect.cjs and credentials.cjs, for the length of one call;
 // the destination runs every remote operation through connection.use(). The handlers (desktop/cloudflare/bridge.cjs) return no token and redact every error.
 // Tests only: SPARK_TEST=1 with SPARK_TEST_CLOUDFLARE points every Cloudflare call, the token included, at the local stand-in.
 // Refused in a packaged Studio (app.isPackaged): see desktop/cloudflare/test-network.cjs.
 const cloudflareTestNetwork=require('./cloudflare/test-network.cjs').testNetwork({env:process.env,packaged:app.isPackaged});
 const cloudflareConnection=require('./cloudflare/connect.cjs').createConnection({network:cloudflareTestNetwork,log:line=>diagnostic('cloudflare',{line}),store:require('./cloudflare/credentials.cjs').createCredentialStore({userData:app.getPath('userData'),safeStorage:require('electron').safeStorage})});
 const cloudflareOptions=()=>({dist,cache:path.join(app.getPath('userData'),'site-staging'),connection:cloudflareConnection,log:line=>diagnostic('cloudflare',{line})});
 for(const [name,fn] of Object.entries(require('./cloudflare/bridge.cjs').cloudflareHandlers({connection:cloudflareConnection,openExternal:url=>shell.openExternal(url),licence:{source:path.join(app.getAppPath(),'LICENSE'),folder:app.getPath('userData'),openPath:file=>shell.openPath(file)},checkLive:()=>{if(!projectRoot)throw Error('Open a tour project first.');return cloudflareMethod().checkLive(projectRoot);},versionShape:()=>{if(!projectRoot)throw Error('Open a tour project first.');return cloudflareMethod().versionShape({root:projectRoot});},ownAddress:{set:o=>{if(!projectRoot)throw Error('Open a tour project first.');return cloudflareMethod().setOwnAddress({root:projectRoot,...o});},remove:o=>{if(!projectRoot)throw Error('Open a tour project first.');return cloudflareMethod().removeOwnAddress({root:projectRoot,...o});},oldSite:o=>{if(!projectRoot)throw Error('Open a tour project first.');return cloudflareMethod().oldSite({root:projectRoot,...o});}},takenDownFile:path.join(app.getPath('userData'),'cloudflare-taken-down.json'),leftovers:{check:o=>{if(!projectRoot)throw Error('Open a tour project first.');return cloudflareMethod().leftovers(projectRoot,o);},remove:o=>{if(!projectRoot)throw Error('Open a tour project first.');return cloudflareMethod().removeLeftovers(projectRoot,o);},dismiss:n=>{if(!projectRoot)throw Error('Open a tour project first.');return cloudflareMethod().dismissLeftover(projectRoot,n);}}})))handle(name,(...args)=>fn(...args));
 // ---- Cloudflare connection end ----
 const cloudflareMethod=()=>require('./publish-methods/cloudflare.cjs').cloudflareMethod({userData:app.getPath('userData'),cloudflare:cloudflareOptions()});
 handle('publish:now',(p,h,input)=>historyTask(async({root,git,sources})=>{
  if(!Array.isArray(input?.confirm)||!input.confirm.includes('keep-copy-destination')){const records=require('./publish-record.cjs');if(await records.isCopy({projectRoot:root}))throw Error('Choose whether this copy should publish to the original tour’s destination first.');}
  const folder=input?.setup?.folder;if(folder){if(typeof folder!=='string'||!path.isAbsolute(folder))throw Error('Choose a website folder first.');const allowed=publicationFolders.has(path.resolve(folder));if(!allowed){const previous=input.destination==='local'&&await findRecordedLocal(root,git);if(!previous||path.relative(previous,folder)!=='')throw Error('Choose a website folder first.');}}
  const project=model.ProjectSchema.parse(p),hosting=model.HostingSchema.parse(h);
  publishRun=await makePublishRun(git);try{return await publishRun.now({root,project,hosting,sources},{destination:input?.destination,setup:input?.setup,confirm:Array.isArray(input?.confirm)?input.confirm.filter(c=>typeof c==='string'):[],remoteHead:typeof input?.remoteHead==='string'&&/^[a-f0-9]{40,64}$/.test(input.remoteHead)?input.remoteHead:undefined,progress:update=>win.webContents.send('publish:progress',update)});}finally{publishRun=undefined;}
 }));
 handle('publish:set-web-page',(on,options)=>historyTask(async({root,git})=>{
  if(typeof on!=='boolean')throw Error('Choose whether to serve a web page.');
  const saved=await publishRecords.readRecord(root);
  if(!saved.places.github?.repository||await publishRecords.isCopy({projectRoot:root,record:saved}))throw Error('Connect the original GitHub publication first.');
  const confirm=on&&Array.isArray(options?.confirm)&&options.confirm.includes('make-public')?['make-public']:[];
  publishRun=await makePublishRun(git);
  try{return await publishRun.setWebPage(on,{root,confirm,progress:update=>win.webContents.send('publish:progress',update)});}
  finally{publishRun=undefined;}
 }));
 handle('publish:web-page-available',async(p,h,setup)=>{
  if(!projectRoot)throw Error('Open a tour project first.');
  const root=projectRoot,git=await getGit().catch(()=>undefined);
  const tour={project:model.ProjectSchema.parse(p),hosting:model.HostingSchema.parse(h),sources};
  return (await makePublishRun(git)).webPageAvailable(root,{setup:{name:String(setup?.name||'').slice(0,200),private:setup?.private!==false},tour,signal:AbortSignal.timeout(9500)});
 });
 handle('publish:readiness',async(p,h)=>{if(!projectRoot)throw Error('Open a tour project first.');const project=model.ProjectSchema.parse(p),hosting=(await require('./publish-scene-host.cjs').forPublishing({root:projectRoot,project,hosting:model.HostingSchema.parse(h)})).hosting;return require('./publish-readiness.cjs').tourReadiness({projectRoot,project,hosting,sources});});
 handle('publish:stop',()=>publishRun?.stop()||false);
 handle('publish:detach-copy',()=>historyTask(async({root})=>{const store=require('./publish-record.cjs'),record=await store.readRecord(root);if(!await store.isCopy({projectRoot:root,record}))throw Error('Only a copy can start a new publication this way.');await store.writeRecord(root,{version:2,current:'',places:{},publishedFrom:'',sceneFiles:record.sceneFiles});}));
 handle('publish:check-scene-files',async(p,h)=>{if(!projectRoot)throw Error('Open a tour project first.');const root=projectRoot,host=require('./publish-scene-host.cjs'),project=model.ProjectSchema.parse(p),{groups,...result}=await host.checkSceneFiles({projectRoot:root,project,hosting:model.HostingSchema.parse(h),sources});await host.rememberChecks(root,project,groups||[]).catch(()=>{});return result;});
 // Earlier versions, put back and delete earlier versions for whichever destination the project uses, through the run controller (issue #31).
 const recordedDestination=async()=>(await require('./publish-record.cjs').readRecord(projectRoot)).current||'';
 handle('publish:versions',async()=>{if(!projectRoot)throw Error('Open a tour project first.');const destination=await recordedDestination();if(!destination)return {kept:false,versions:[]};return (await makePublishRun(await getGit().catch(()=>undefined))).listPublishedVersions({destination,root:projectRoot});});
 handle('publish:put-back',async id=>{if(!projectRoot)throw Error('Open a tour project first.');const root=projectRoot,destination=await recordedDestination();return (await makePublishRun(await getGit().catch(()=>undefined))).putBack(String(id||''),{destination,root,tour:{root},running:!!publishRun});});
 handle('publish:delete-earlier-versions',async()=>{if(!projectRoot)throw Error('Open a tour project first.');const destination=await recordedDestination();return (await makePublishRun(await getGit().catch(()=>undefined))).deleteEarlierVersions({destination,root:projectRoot,running:!!publishRun});});
 const attachCloudflare=async(address,connect)=>{if(!projectRoot)throw Error('Open a tour project first.');const method=cloudflareMethod(),result=await method.attach({address:String(address||'')});if(connect===true)await method.connectFound(projectRoot,result.found);return {ok:true,...result};};
 handle('publish:forget',async destination=>{if(!projectRoot)throw Error('Open a tour project first.');if(destination!=='cloudflare')throw Error('Not available for this destination.');await cloudflareMethod().forget(projectRoot);return true;});
 handle('publish:check-setup',async input=>{if(!projectRoot)throw Error('Open a tour project first.');const root=projectRoot,git=await getGit().catch(()=>undefined);if(input?.destination==='local'){const folder=input.setup?.folder;const selected=typeof folder==='string'&&path.isAbsolute(folder);const recorded=selected&&!publicationFolders.has(path.resolve(folder))?await findRecordedLocal(root,git):'';if(!selected||!publicationFolders.has(path.resolve(folder))&&(!recorded||path.relative(recorded,folder)!==''))throw Error('Choose a website folder first.');return (await makePublishRun(git)).checkSetup(root,{destination:'local',setup:{folder,projectRoot:root}});}return (await makePublishRun(git)).checkSetup(root,input||{});});
 handle('publish:status',async(p,h,options)=>{if(!projectRoot)throw Error('Open a tour project first.');const project=model.ProjectSchema.parse(p),hosting=model.HostingSchema.parse(h),online=options?.online===true,git=await getGit().catch(()=>undefined);// Right after a publish the panel still shows its last step while Studio reads the tour again: that read is counted
 // on the publish progress channel ("{checked} of {toCheck}" files), so a long check is seen to move.
 const onFile=options?.afterPublish===true?require('./tour-files.cjs').fileCounter(projectRoot,update=>win.webContents.send('publish:progress',{step:'confirming',...update,canStop:false}),'Checking the published version.'):undefined;return require('./publish-status.cjs').status({projectRoot,project,hosting,sources,online,onFile,destination:options?.destination==='github'||options?.destination==='local'||options?.destination==='cloudflare'?options.destination:undefined,userData:app.getPath('userData'),git,localStatus:({destination,place})=>destination==='cloudflare'?cloudflareMethod().localStatus({place}):null,destinationStatus:async({destination,place})=>{if(destination==='cloudflare')return cloudflareMethod().status({place});if(destination!=='github')return {};const gh=await getGh(),client=gh?githubTools.client(gh):undefined;return require('./publish-methods/github.cjs').githubMethod({client}).status({place,signal:AbortSignal.timeout(19500)});},timeoutMs:20000});});
 handle('history:open-helper',async kind=>{const urls={github:'https://github.com/new',gitlab:'https://gitlab.com/projects/new',git:'https://gitforwindows.org/'};if(!Object.hasOwn(urls,kind))throw Error('Unknown Git helper.');await shell.openExternal(urls[kind]);});
 handle('tour:estimate',async(p,h)=>{if(!projectRoot)throw Error('Open a tour project first.');const project=model.ProjectSchema.parse(p),hosting=(await require('./publish-scene-host.cjs').forPublishing({root:projectRoot,project,hosting:model.HostingSchema.parse(h)})).hosting;return require('./tour-files.cjs').estimateWebsite({projectRoot,project,hosting,sources,dist});});
 handle('conversion:cancel',async()=>{conversion?.cancel();});
 handle('asset:ply',options=>resourceImports.run(async owner=>{requireIdleImports();if(!owner.root)throw Error('Create or open a project first.');const settings=conversionOptions(options);busy=true;try{const result=await dialog.showOpenDialog(win,{title:'Import Gaussian splat PLY',properties:['openFile'],filters:[{name:'Gaussian splat PLY',extensions:['ply']}]});owner.assertCurrent();const source=result.filePaths[0];if(!source)return null;conversion=convertPlyToSogs({source,projectRoot:owner.root,tools:sogsTools,...settings,progress:text=>{if(!win.isDestroyed())win.webContents.send('progress',text);}});const reference=await conversion.promise;owner.assertCurrent();return reference;}finally{conversion=undefined;busy=false;}}));
 handle('asset:voxel-collision-save',async(json,bin)=>{requireIdleImports();if(!projectRoot)throw Error('Create or open a project first.');busy=true;try{return await require('./voxel-collision.cjs').saveVoxelCollision(projectRoot,json,bin);}finally{busy=false;}});
 handle('asset:collision-log-begin',async summary=>{if(!projectRoot)throw Error('Open a project before generating collision.');if(collisionLogs.size>=16)throw Error('Too many collision diagnostic jobs are active.');const log=await require('./collision-diagnostics.cjs').CollisionDiagnostics.create(projectRoot,summary,app.getVersion());collisionLogs.set(log.id,log);return {id:log.id,path:log.relativePath};});
 handle('asset:collision-log',async(id,event)=>{const log=collisionLogs.get(id);if(!log)throw Error('Collision diagnostic job is no longer active.');try{return await log.append(event);}finally{if(log.closed)collisionLogs.delete(id);}});
 const performance=await import('../shared/performance.mjs');
 handle('performance:import',()=>resourceImports.run(async owner=>{const result=await dialog.showOpenDialog(win,{title:'Import performance preset',properties:['openFile'],filters:[{name:'Performance preset',extensions:['json']}]});owner.assertCurrent();if(!result.filePaths[0])return null;const file=result.filePaths[0];if((await fs.stat(file)).size>65536)throw Error('Preset file is too large.');const preset=performance.PerformancePresetSchema.parse(JSON.parse(await fs.readFile(file,'utf8')));owner.assertCurrent();return preset;}));
 handle('performance:export',async value=>{const preset=performance.PerformancePresetSchema.parse(value);const result=await dialog.showSaveDialog(win,{title:'Save performance preset',defaultPath:preset.name.replace(/[^a-zA-Z0-9 _-]/g,'')+'.performance.json',filters:[{name:'Performance preset',extensions:['json']}]});if(result.canceled||!result.filePath)return null;await atomicJson(result.filePath,preset);return result.filePath;});
 handle('asset:preview-save',(data,captured)=>resourceImports.run(async owner=>{if(!owner.root)throw Error('Create or open a project first.');return assetFiles.savePreview(owner.root,data,captured,owner.assertCurrent);}));
 handle('asset:image-file',file=>resourceImports.run(async owner=>{if(!owner.root)throw Error('Create or open a project first.');return assetFiles.copyImage(owner.root,file,owner.assertCurrent);}));
 handle('asset:import',kind=>resourceImports.run(async owner=>{
  if(!owner.root)throw Error('Create or open a project first.');
  if(kind==='rad')throw Error('RAD import is disabled in this Radix preview. Replace the source with SOG or PLY.');
  if(!['sogs','sog-object','collider','html','audio','image'].includes(kind))throw Error('Invalid asset type.');
  const single=kind==='sog-object';
  const filter=single?sceneImportFilters.sog:kind==='sogs'?sceneImportFilters.sogs:{name:kind,extensions:kind==='collider'?['glb','json']:kind==='html'?['html','htm']:kind==='audio'?['mp3','wav','ogg','m4a','aac','flac','webm']:['png','jpg','jpeg','webp','svg','gif','avif','ico']};
  const title=single?'Choose a single-file SOG for inspection':kind==='html'?'Select HTML page (its containing folder is included on export)':'Choose '+kind;
  const result=await dialog.showOpenDialog(win,{title,properties:['openFile'],filters:[filter]});
  owner.assertCurrent();const file=result.filePaths[0];if(!file)return null;
  if(kind==='sogs'&&isZip(file)){busy=true;try{const extracted=await extractSogZip({source:file,projectRoot:owner.root});try{owner.assertCurrent();}catch(error){await extracted.discard();throw error;}return {ref:extracted.reference,name:assetFiles.originalName(file)};}finally{busy=false;}}
  if(single||kind==='sogs')await sogFiles(file,{archiveOnly:single});
  return {ref:await registerSource(owner,{dir:path.dirname(file),kind:single?'sogs':kind,file:assetReference(path.basename(file))},path.basename(file)),name:assetFiles.originalName(file)};
 }));
 handle('asset:validate',async(p,h={})=>{const errors=model.validateProject(p);const parsed=model.ProjectSchema.safeParse(p);if(!parsed.success)return errors;const inventory=await require('./tour-files.cjs').collectTourFiles({projectRoot,project:parsed.data,hosting:model.HostingSchema.parse(h),sources,resolveHosting:true});errors.push(...inventory.missing.map(text=>'Missing or invalid asset: '+text));return errors;});
 // The asset manager (specs/assets, plan T2): sizes and the not-used list, Show in folder, Recycle Bin, Find file, Add files.
 const assetSizes=assetFiles.createSizeCache();
 const assetRefs=list=>Array.isArray(list)?list.filter(ref=>typeof ref==='string'&&ref.length&&ref.length<=8192).slice(0,100000):[];
 handle('asset:facts',async(p,h={},refs=[])=>{if(!projectRoot)throw Error('Open a tour project first.');return assetFiles.assetFacts({projectRoot,project:model.ProjectSchema.parse(p),hosting:model.HostingSchema.parse(h),sources,cache:assetSizes,refs:assetRefs(refs)});});
 handle('asset:reveal',async ref=>{if(!projectRoot)throw Error('Open a tour project first.');shell.showItemInFolder(await assetFiles.revealPath({projectRoot,sources,ref}));});
 // Only Recycle Bin moves: shell.trashItem, never fs.rm. The current, saved and recovery tours and `keep` (Undo/Redo) protect their files.
 handle('asset:trash',(p,h,refs,keep)=>resourceImports.run(async owner=>{if(!owner.root)throw Error('Open a tour project first.');requireIdleImports();const project=model.ProjectSchema.parse(p),hosting=model.HostingSchema.parse(h||{});const saved=await read(path.join(owner.root,'config','tour.json'),null).catch(()=>null),recovery=await read(path.join(owner.root,'autosave.json'),null).catch(()=>null);owner.assertCurrent();busy=true;try{return await assetFiles.trashFiles({projectRoot:owner.root,sources:owner.sources,refs:assetRefs(refs),keep:assetRefs(keep),projects:[{project,hosting},saved,recovery],trashItem:file=>shell.trashItem(file),persist:()=>persistSources(owner.root,owner.sources),assertCurrent:owner.assertCurrent});}finally{busy=false;}}));
 handle('asset:find',ref=>resourceImports.run(async owner=>{if(!owner.root)throw Error('Open a tour project first.');const options=assetFiles.findDialog({projectRoot:owner.root,sources:owner.sources,ref});const result=await dialog.showOpenDialog(win,{...options,properties:['openFile']});owner.assertCurrent();const file=result.filePaths[0];if(!file)return null;return assetFiles.findFile({projectRoot:owner.root,sources:owner.sources,ref,file,cache:assetSizes,update:async(prefix,info)=>{owner.assertCurrent();const prior=owner.sources[prefix];owner.sources[prefix]=info;try{await persistSources(owner.root,owner.sources);owner.assertCurrent();}catch(error){sourceWrites=sourceRegistry.rollback(owner.root,owner.sources,prefix,info,prior);await sourceWrites.catch(failure=>diagnostic('source-registration-rollback-error',{message:String(failure)}));throw error;}}});}));
 handle('asset:add',kinds=>resourceImports.run(async owner=>{if(!owner.root)throw Error('Create or open a project first.');const result=await dialog.showOpenDialog(win,{title:'Add files',properties:['openFile','multiSelections'],filters:assetFiles.addFilters(kinds)});owner.assertCurrent();if(!result.filePaths.length)return [];return assetFiles.addFiles({projectRoot:owner.root,files:result.filePaths,assertCurrent:owner.assertCurrent,validateSog:(file,options)=>sogFiles(file,options),link:(info,filename)=>registerSource(owner,info,filename),extractZip:async file=>{busy=true;try{const extracted=await extractSogZip({source:file,projectRoot:owner.root});try{owner.assertCurrent();}catch(error){await extracted.discard();throw error;}return extracted.reference;}finally{busy=false;}}});}));
 // A plain export into an empty folder, used only by the Electron checks (scripts/export-tour-portable.mjs); authors publish to A folder on this computer.
 handle('tour:export',async(p,h,portable)=>{requireIdleImports();const destination=await folder('Export into an empty folder');if(!destination)return null;busy=true;try{return await exportTour({project:p,hosting:h,portable,projectRoot,sources,destination,dist,launcher:app.isPackaged?path.join(process.resourcesPath,'Launch Tour.exe'):path.join(__dirname,'..','launcher','Launch Tour.exe'),progress:s=>win.webContents.send('progress',s)});}finally{busy=false;}});
 await win.loadURL(base+'editor.html');
});
app.on('before-quit',()=>{closeCollisionLogs('cancelled','Editor closed before collision generation finished.');githubLogin?.cancel();void publication?.dispose().catch(()=>{});conversion?.cancel();imports?.cancelAll();});
app.on('window-all-closed',()=>{conversion?.cancel();imports?.cancelAll();server?.close();app.quit();});
