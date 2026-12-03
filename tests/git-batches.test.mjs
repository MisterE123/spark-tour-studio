import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),tools=require('../desktop/git.cjs'),{auditUpload,networkRunner}=require('../desktop/git-network.cjs'),{pushCommit}=require('../desktop/git-batches.cjs'),git=await tools.findGit();
test('a large initial snapshot uploads in bounded batches, resumes after interruption and preserves exact history and working changes',async()=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'tour batch ')),root=path.join(base,'source'),bare=path.join(base,'remote.git');await fs.mkdir(root);
 try{await tools.runGit(git.executable,root,['init','-b','main']);await tools.setAuthor(git.executable,root,{name:'Batch test',email:'test@example.test'});await tools.runGit(git.executable,null,['init','--bare',bare]);await tools.runGit(git.executable,bare,['config','receive.maxInputSize','20000']);await tools.runGit(git.executable,root,['remote','add','origin',bare]);for(let i=0;i<8;i++)await fs.writeFile(path.join(root,'asset-'+i+'.bin'),crypto.randomBytes(7000));await tools.runGit(git.executable,root,['add','.']);await tools.runGit(git.executable,root,['commit','-m','Large original initial snapshot']);const original=(await tools.runGit(git.executable,root,['rev-parse','HEAD'])).output.trim();await fs.writeFile(path.join(root,'draft.txt'),'uncommitted draft');await fs.appendFile(path.join(root,'asset-0.bin'),'local edit');
  const audit=await auditUpload({root,git,allowBatches:true});const transport=networkRunner(git);await assert.rejects(transport(root,['push','origin','HEAD:refs/heads/main']),/maximum|unpacker|index-pack/);
  let batches=0;const commands=[],net=async(folder,args,options)=>{commands.push(args);if(args[0]==='push'&&args.at(-1).includes(':refs/heads/spark-tour-upload-')&&++batches===3)throw Error('Simulated connection interruption');return transport(folder,args,options);};
  await assert.rejects(pushCommit({git,root,remote:'origin',reference:'refs/heads/main',revision:original,audit,net,limit:8000}),/Retry.*resume/);assert.equal((await tools.runGit(git.executable,root,['rev-parse','HEAD'])).output.trim(),original);await assert.rejects(tools.runGit(git.executable,bare,['rev-parse','main']));const temporary=(await tools.runGit(git.executable,bare,['for-each-ref','--format=%(refname)','refs/heads/'])).output.trim();assert.match(temporary,/spark-tour-upload/);
  const progress=[];let enteredFinal=0,lostAck=0;const lostResponse=async(folder,args,opts)=>{const result=await transport(folder,args,opts);if(args.includes('push')&&args.at(-1)===original+':refs/heads/main'){lostAck++;throw Error('Simulated disconnected after final ref changed');}return result;};const resumed=await pushCommit({git,root,remote:'origin',reference:'refs/heads/main',revision:original,audit,net:lostResponse,limit:8000,progress:text=>progress.push(text),onFinal:()=>enteredFinal++});assert.equal(enteredFinal,1);assert.equal(lostAck,1);assert.equal(resumed.batches,8);assert.equal(progress.filter(text=>text.startsWith('Uploading batch')).length,6);assert.equal((await tools.runGit(git.executable,bare,['rev-parse','main'])).output.trim(),original);assert.equal((await tools.runGit(git.executable,bare,['rev-list','--count','main'])).output.trim(),'1');assert.equal((await tools.runGit(git.executable,bare,['for-each-ref','--format=%(refname)','refs/heads/spark-tour-upload-*'])).output.trim(),'');assert.match(await fs.readFile(path.join(root,'draft.txt'),'utf8'),/draft/);assert.equal((await fs.readFile(path.join(root,'asset-0.bin'))).length,7010);assert.ok(commands.every(args=>!args.includes('--force')));
 }finally{if(process.env.SPARK_KEEP_TEST==='1')console.log('Retained '+base);else await fs.rm(base,{recursive:true,force:true});}
});
test('stopping after a temporary batch leaves destination ref unchanged and resumes only missing batches',async t=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'tour batch stop ')),root=path.join(folder,'work'),bare=path.join(folder,'remote.git');
 t.after(()=>fs.rm(folder,{recursive:true,force:true}));
 await fs.mkdir(root);
 const run=(cwd,args,opts)=>tools.runGit(git.executable,cwd,args,opts);
 await run(root,['init','-b','main']);
 await tools.setAuthor(git.executable,root,{name:'Batch test',email:'test@example.test'});
 await run(null,['init','--bare',bare]);
 await run(bare,['config','receive.maxInputSize','20000']);
 await run(root,['remote','add','origin',bare]);
 for(let i=0;i<4;i++)await fs.writeFile(path.join(root,i+'.bin'),crypto.randomBytes(7000));
 await run(root,['add','.']);await run(root,['commit','-m','Batch Stop']);
 const revision=(await run(root,['rev-parse','HEAD'])).output.trim();
 const audit=await auditUpload({root,git,allowBatches:true}),transport=networkRunner(git),controller=new AbortController();
 const stop=new Error('User stopped this upload'),reference='refs/heads/main';
 let sent=0,final=false;
 const network=async(cwd,args,opts)=>{
  const result=await transport(cwd,args,opts);
  if(args[0]==='push'&&args.at(-1).includes(':refs/heads/spark-tour-upload-')){sent++;controller.abort(stop);}
  return result;
 };
 const settings={git,root,remote:'origin',reference,revision,audit,limit:8000};
 await assert.rejects(pushCommit({...settings,net:network,signal:controller.signal,onFinal(){final=true;}}),error=>error===stop);
 assert.equal(sent,1);assert.equal(final,false);
 await assert.rejects(run(bare,['rev-parse',reference]));
 const resumed=[];
 const result=await pushCommit({...settings,net:transport,progress:s=>resumed.push(s)});
 assert.equal(result.batches,4);
 assert.equal(resumed.filter(s=>s.startsWith('Uploading batch')).length,3);
 assert.equal((await run(bare,['rev-parse',reference])).output.trim(),revision);
 assert.equal((await run(bare,['for-each-ref','--format=%(refname)','refs/heads/spark-tour-upload-*'])).output.trim(),'');
});
