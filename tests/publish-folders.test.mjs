import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import folders from '../desktop/publish-folders.cjs';

async function fixture(t) {
 const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'studio website folders '))), root=path.join(base,'Working');
 t.after(()=>fs.rm(base,{recursive:true,force:true}));await fs.mkdir(root);
 return {base,root};
}
test('chooses a sibling, skips an unrelated folder and adopts its own',async t=>{
 const {base,root}=await fixture(t),first=await folders.chooseWebsiteFolder({root});
 assert.equal(first,path.join(base,'Working website'));
 await fs.writeFile(path.join(first,'unrelated.txt'),'keep');
 assert.equal(await folders.chooseWebsiteFolder({root}),path.join(base,'Working website (2)'));
 await fs.mkdir(path.join(first,'config'));
 await fs.writeFile(path.join(first,'config','site-publication.json'),JSON.stringify({format:'spark-tour-site',version:1,files:[],siteId:'abc12345'}));
 assert.equal(await folders.chooseWebsiteFolder({root,siteId:'abc12345'}),first);
 await assert.rejects(folders.chooseWebsiteFolder({root,folder:root}),/separate/);
 assert.equal(await fs.readFile(path.join(first,'unrelated.txt'),'utf8'),'keep');
});
test('falls back to Documents only when the project parent cannot be written',async t=>{
 const {base,root}=await fixture(t),documents=path.join(base,'Documents');await fs.mkdir(documents);
 const ops={...fs,mkdir:async(...args)=>{if(path.dirname(args[0])===base)throw Object.assign(Error('not writable'),{code:'EACCES'});return fs.mkdir(...args);}};
 assert.equal(await folders.chooseWebsiteFolder({root,title:'Grace: Chapel',documents,ops}),path.join(documents,'3DGS Perspectives','Grace  Chapel website'));
});
