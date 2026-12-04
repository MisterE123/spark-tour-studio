import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {zipSync,strToU8} from 'fflate';
import {inspectSogMeta,inspectSogLod,MAX_SOG_PALETTE} from '../shared/sog-metadata.mjs';
import {sogLodFixture,sogV3LodFixture,singleSogV3Fixture,sogV3WidePaletteFixture} from './sog-fixtures.mjs';

const require=createRequire(import.meta.url);
const {sogFiles,describeModel}=require('../desktop/sogs.cjs');
const {extractSogZip,findScene,NOT_SOG}=require('../desktop/sogs-zip.cjs');
const json=bytes=>JSON.parse(Buffer.from(bytes).toString('utf8'));
const temporary=async t=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sog v3 #100% '));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;};
const writeFiles=async(dir,files)=>{for(const [name,bytes] of Object.entries(files)){const file=path.join(dir,...name.split('/'));await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);}};

// The decoder bundled for Node: WebP pixels come from splat-transform's own
// codec in place of the browser's ImageBitmap path.
const sogSource=fileURLToPath(new URL('../src/rendering/radix/sog/sog.ts',import.meta.url));
const {outputFiles:[runtime]}=await build({
 stdin:{contents:`export * from ${JSON.stringify(sogSource)};export {screenFilter} from ${JSON.stringify(fileURLToPath(new URL('../src/rendering/radix/sog/screen-filter.ts',import.meta.url)))};export {parseLod} from ${JSON.stringify(fileURLToPath(new URL('../src/rendering/radix/sog/lod.ts',import.meta.url)))};export {Splats} from ${JSON.stringify(fileURLToPath(new URL('../src/rendering/radix/vendor/radix-core.module.js',import.meta.url)))};`,resolveDir:path.dirname(sogSource),loader:'ts'},
 bundle:true,write:false,format:'esm',platform:'node',external:['@playcanvas/splat-transform'],
 plugins:[{name:'node-webp',setup(b){b.onResolve({filter:/\/webp\.js$/},()=>({path:'node-webp',namespace:'node-webp'}));b.onLoad({filter:/.*/,namespace:'node-webp'},()=>({contents:`import {WebPCodec} from '@playcanvas/splat-transform';let codec;export async function decodePixels(bytes){codec??=await WebPCodec.create();const {rgba,width,height}=codec.decodeRGBA(bytes);return {rgba:new Uint8Array(rgba),width,height};}export const decodeBitmap=()=>{throw Error('no bitmaps in Node');};`,loader:'js',resolveDir:path.dirname(sogSource)}));}}],
});
const runtimeFile=fileURLToPath(new URL(`./.sog-v3-runtime-${process.pid}.mjs`,import.meta.url));
await fs.writeFile(runtimeFile,runtime.contents);
const radix=await import(pathToFileURL(runtimeFile).href).finally(()=>fs.rm(runtimeFile,{force:true}));

test('SOG metadata of versions 1, 2 and 3 is checked by each version\'s rules',async()=>{
 const v2=json(sogLodFixture().files['0_0/meta.json']),{files}=await sogV3LodFixture(),v3=json(files['0_0/meta.json']),coarse=json(files['2_0/meta.json']);
 const v1={means:{shape:[4,3],mins:[0,0,0],maxs:[1,1,1],files:['means_l.webp','means_u.webp']},scales:{mins:[0,0,0],maxs:[1,1,1],files:['scales.webp']},quats:{files:['quats.webp']},sh0:{mins:[0,0,0,0],maxs:[1,1,1,1],files:['sh0.webp']}};
 assert.deepEqual(inspectSogMeta(v1),{version:1,count:4,model:undefined,files:['means_l.webp','means_u.webp','scales.webp','quats.webp','sh0.webp']});
 assert.equal(inspectSogMeta(v2).version,2);assert.equal(inspectSogMeta(v2).model,undefined);
 // What splat-transform 3.13 writes today: version 3, its generator, model, one band of SH, opacity above 1 in the coarse levels
 assert.equal(v3.version,3);assert.match(v3.asset.generator,/^splat-transform v3\.13\./);assert.equal(v3.model,'antialiased');assert.equal(v3.shN.bands,1);
 assert.ok(coarse.opacity.max>1&&coarse.opacity.max<=1.5625);
 const inspected=inspectSogMeta(v3);
 assert.equal(inspected.version,3);assert.equal(inspected.count,256);assert.equal(inspected.model,'antialiased');
 assert.deepEqual(inspected.files,['means_l.webp','means_u.webp','scales.webp','quats.webp','sh0.webp','shN_centroids.webp','shN_labels.webp']);
 assert.equal(inspectSogMeta(coarse).version,3);
 // model, on every version that can carry it
 for(const model of ['default','antialiased','2dgs']){assert.equal(inspectSogMeta({...v3,model}).model,model);assert.equal(inspectSogMeta({...v2,model}).model,model);}
 for(const model of ['mip','Antialiased','',3,null])assert.throws(()=>inspectSogMeta({...v3,model}),/does not know how to draw\. Studio draws ordinary, "antialiased" and "2dgs" scenes\./);
 // version 3 only: opacity above 1, four bands, larger palettes, blind data
 assert.throws(()=>inspectSogMeta({...v2,opacity:{max:1.2}}),/opacity range/);
 for(const max of [1,1.6,'1.2',undefined])assert.throws(()=>inspectSogMeta({...v3,opacity:{max}}),/opacity range/);
 assert.equal(inspectSogMeta({...v3,shN:{...v3.shN,bands:4}}).version,3);
 for(const bands of [0,5,undefined,2.5])assert.throws(()=>inspectSogMeta({...v3,shN:{...v3.shN,bands}}),/harmonic degree/);
 assert.throws(()=>inspectSogMeta({...v2,shN:{...v3.shN,bands:4}}),/harmonic degree/);
 // Palettes past 65,536 entries draw (Casual_03_Urban has 206,144); past 262,144 the palette image is too tall for some devices
 for(const count of [65537,206144,MAX_SOG_PALETTE])assert.equal(inspectSogMeta({...v3,shN:{...v3.shN,count}}).count,256);
 assert.throws(()=>inspectSogMeta({...v3,shN:{...v3.shN,count:MAX_SOG_PALETTE+1}}),/color palette has 262,145 entries, more than the 262,144 that fit in an image every graphics device can load\. Export it again with splat-transform's --sh-palette-size 262144 option\./);
 assert.throws(()=>inspectSogMeta({...v2,shN:{...v2.shN??v3.shN,count:65537}}),/palette size is invalid/);
 assert.throws(()=>inspectSogMeta({...v3,shN:{...v3.shN,count:2**24+1}}),/palette size is invalid/);
 const blind=[{files:['blind_0.webp'],fields:[{name:'segment',type:'u16'},{name:'depth',type:'unorm8',range:[0.5,40]}]}];
 assert.deepEqual(inspectSogMeta({...v3,blind,extras:{capturedBy:'rig'},comments:['Postshot']}).files.slice(-1),['blind_0.webp']);
 for(const bad of [[{files:['blind_0.webp'],fields:[]}],[{files:['blind_0.webp'],fields:[{name:'x',type:'u64'}]}],[{files:[],fields:[{name:'x',type:'u8'}]}],{}])assert.throws(()=>inspectSogMeta({...v3,blind:bad}),/blind data/);
 assert.throws(()=>inspectSogMeta({...v2,blind}),/blind data/);
 for(const version of [0,4,'3'])assert.throws(()=>inspectSogMeta({...v3,version}),/metadata version is not supported/);
});

test('a streamed SOG manifest carries its model to every chunk',async()=>{
 const {files}=await sogV3LodFixture(),lod=json(files['lod-meta.json']);
 assert.equal(lod.version,1);assert.equal(lod.model,'antialiased');
 assert.equal(inspectSogLod(lod).model,'antialiased');
 assert.equal(inspectSogLod({...lod,model:undefined}).model,undefined);
 assert.throws(()=>inspectSogLod({...lod,model:'mip'}),/does not know how to draw/);
 assert.equal(radix.parseLod(lod,'https://scene.invalid/lod-meta.json').model,'antialiased');
 assert.equal(radix.parseLod({...lod,model:undefined},'https://scene.invalid/lod-meta.json').model,undefined);
 const plain=json((await sogV3LodFixture({antialiased:false})).files['lod-meta.json']);
 assert.equal(plain.model,undefined);assert.equal(inspectSogLod(plain).model,undefined);
});

test('each model draws with the screen-space filter it was trained with',()=>{
 // Ordinary and 2DGS: the 0.3 px² dilation of 3DGS training, opacity unchanged. Antialiased: 0.1 px², opacity compensated.
 for(const model of [undefined,'default','2dgs'])assert.deepEqual(radix.screenFilter(model),{preBlurAmount:0.3,blurAmount:0});
 assert.deepEqual(radix.screenFilter('antialiased'),{preBlurAmount:0,blurAmount:0.1});
 assert.match(describeModel('antialiased'),/anti-aliasing/);assert.equal(describeModel(undefined),'');
});

test('the Radix decoder reads version 3 as splat-transform\'s own reader does',async()=>{
 const {MemoryReadFileSystem,readSog}=await import('@playcanvas/splat-transform');
 const {files}=await sogV3LodFixture(),q={x:0,y:0,z:0,w:1};
 for(const level of ['0_0','2_0']){
  const archive=zipSync(Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith(level+'/')).map(([name,data])=>[name.slice(4),data])),{level:0});
  const input=await radix.openSogInput(new Uint8Array(archive),{name:level+'.sog'});
  assert.equal(input.kind,'sog');const {meta}=input.source;
  assert.equal(meta.version,3);assert.equal(meta.model,'antialiased');assert.equal(meta.degree,1);assert.equal(meta.paletteSize,json(files[level+'/meta.json']).shN.count);
  const decoded=await radix.decodeSog(input.source,{layout:'extSplats'});
  assert.equal(decoded.degree,1);assert.equal(decoded.palette.size,meta.paletteSize);
  const readFs=new MemoryReadFileSystem();for(const [name,data] of Object.entries(files))if(name.startsWith(level+'/'))readFs.set(name,data);
  const table=await readSog(readFs,level+'/meta.json'),column=name=>table.getColumnByName(name).data;
  const [x,y,z,w,rx,ry,rz,s0,s1,s2,opacity]=['x','y','z','rot_0','rot_1','rot_2','rot_3','scale_0','scale_1','scale_2','opacity'].map(column);
  const splat=radix.Splats.makeExtSplat(),bundle=radix.Splats.get(decoded.data).bundle,labels=decoded.data.bundles.shLabel.channels.label.data;
  const trueAlpha=radix.alphaTable(meta),sh0=await (async()=>{const {WebPCodec}=await import('@playcanvas/splat-transform');return (await WebPCodec.create()).decodeRGBA(files[level+'/sh0.webp']).rgba;})();
  let above=0;
  for(let i=0;i<meta.count;i++){
   radix.Splats.decodeExt(bundle,i,splat);
   assert.ok(Math.abs(splat.center.x-x[i])<1e-6&&Math.abs(splat.center.y-y[i])<1e-6&&Math.abs(splat.center.z-z[i])<1e-6,`center ${i}`);
   // The exponential map, against splat-transform's decodeQuatExpMap; Radix stores rotations in 32 bits
   q.x=rx[i];q.y=ry[i];q.z=rz[i];q.w=w[i];const dot=Math.abs(q.x*splat.quaternion.x+q.y*splat.quaternion.y+q.z*splat.quaternion.z+q.w*splat.quaternion.w);
   assert.ok(dot>0.9995,`rotation ${i}: ${dot}`);
   for(const [axis,value] of [['x',s0[i]],['y',s1[i]],['z',s2[i]]])assert.ok(Math.abs(Math.log(splat.scales[axis])-value)<2e-3,`scale ${i}`);
   // (b / 204)², drawn clamped to 1
   const alpha=trueAlpha[sh0[i*4+3]];if(alpha>1)above++;
   assert.ok(Math.abs(splat.opacity-Math.min(alpha,1))<=1/256,`opacity ${i}: ${splat.opacity} ${alpha}`);
   if(alpha<1)assert.ok(Math.abs(alpha-1/(1+Math.exp(-opacity[i])))<1e-4,`opacity ${i} agrees with splat-transform`);
   assert.ok(labels[i]<meta.paletteSize);
  }
  if(level==='2_0')assert.ok(above>0,'the coarse level holds opacity above 1, drawn as 1');
  // SH through the palette, against splat-transform's f_rest
  const coefficients=new Float32Array(72);
  for(let i=0;i<meta.count;i+=17){decoded.palette.get(labels[i],coefficients);for(let k=0;k<3;k++)for(let c=0;c<3;c++)assert.ok(Math.abs(coefficients[k*3+c]-column('f_rest_'+(c*3+k))[i])<0.02,`sh ${i}`);}
 }
});

test('a .sog archive bundled by splat-transform opens in the Radix loader',async()=>{
 const input=await radix.openSogInput(new Uint8Array(await singleSogV3Fixture()),{name:'scene.sog',requireArchive:true});
 assert.equal(input.kind,'sog');assert.equal(input.source.meta.version,3);assert.equal(input.source.meta.model,'antialiased');assert.equal(input.source.meta.count,256);
 const decoded=await radix.decodeSog(input.source,{layout:'extSplats'});assert.equal(decoded.degree,1);assert.equal(decoded.data.count,256);
});

test('a palette past 65,536 entries validates, decodes with 32-bit labels and gives splat-transform\'s colors',async()=>{
 const {MemoryReadFileSystem,readSog}=await import('@playcanvas/splat-transform');
 const {files,count}=await sogV3WidePaletteFixture(),meta=json(files['0_0/meta.json']);
 assert.equal(meta.version,3);assert.equal(meta.shN.count,70000);assert.ok(meta.shN.count>65536);
 assert.equal(inspectSogMeta(meta).count,count);
 const archive=zipSync(Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('0_0/')).map(([name,data])=>[name.slice(4),data])),{level:0});
 const input=await radix.openSogInput(new Uint8Array(archive),{name:'wall.sog'}),decoded=await radix.decodeSog(input.source,{layout:'extSplats'});
 const labels=decoded.data.bundles.shLabel.channels.label;
 assert.equal(labels.format,'uint32');assert.equal(decoded.palette.size,70000);
 assert.ok(labels.data.subarray(0,count).some(label=>label>=65536),'labels use the third byte');
 // Small palettes keep 16-bit labels
 const small=await radix.openSogInput(new Uint8Array(await singleSogV3Fixture()),{name:'small.sog'});
 assert.equal((await radix.decodeSog(small.source,{layout:'extSplats'})).data.bundles.shLabel.channels.label.format,'uint16');
 // Every SH coefficient, against splat-transform's reader. Radix stores each coefficient triple with a shared exponent and 8-bit mantissas: within 0.004 here (coefficients up to 0.3).
 const readFs=new MemoryReadFileSystem();for(const [name,data] of Object.entries(files))readFs.set(name,data);
 const table=await readSog(readFs,'0_0/meta.json'),rest=Array.from({length:9},(_,k)=>table.getColumnByName('f_rest_'+k).data);
 const coefficients=new Float32Array(72);let worst=0,wide=0;
 for(let i=0;i<count;i++){const label=labels.data[i];if(label>=65536)wide++;decoded.palette.get(label,coefficients);for(let k=0;k<3;k++)for(let c=0;c<3;c++)worst=Math.max(worst,Math.abs(coefficients[k*3+c]-rest[c*3+k][i]));}
 assert.ok(wide===count-65536,`${wide} splats use entries past 65,535`);
 assert.ok(worst<0.004,'largest SH difference '+worst);
});

test('a version 3 streamed folder and .sog archive pass the importer checks',async t=>{
 const dir=await temporary(t),{files}=await sogV3LodFixture();await writeFiles(dir,files);
 const graph=await sogFiles(path.join(dir,'lod-meta.json'));
 assert.equal(graph.format,'sog-lod');assert.equal(graph.lodLevels,3);assert.equal(graph.count,256);assert.equal(graph.model,'antialiased');
 assert.deepEqual(graph.files.map(file=>file.path).filter(name=>name.startsWith('2_0/')).sort(),['2_0/means_l.webp','2_0/means_u.webp','2_0/meta.json','2_0/quats.webp','2_0/scales.webp','2_0/sh0.webp','2_0/shN_centroids.webp','2_0/shN_labels.webp']);
 const plain=path.join(dir,'plain');await writeFiles(plain,(await sogV3LodFixture({antialiased:false})).files);
 assert.equal((await sogFiles(path.join(plain,'lod-meta.json'))).model,undefined);
 const archive=path.join(dir,'object.sog');await fs.writeFile(archive,await singleSogV3Fixture());
 const single=await sogFiles(archive,{archiveOnly:true});assert.equal(single.count,256);assert.equal(single.model,'antialiased');
 // A manifest whose chunk names a model Studio does not know is refused with the same sentence
 const meta=json(files['1_0/meta.json']);meta.model='splat-of-the-future';await fs.writeFile(path.join(dir,'1_0/meta.json'),JSON.stringify(meta));
 await assert.rejects(sogFiles(path.join(dir,'lod-meta.json')),/"splat-of-the-future", which Studio does not know how to draw/);
});

// The same archive as a ZIP64 writer lays it out: every size and offset in the
// ZIP64 extra field, and the ZIP64 end records before the classic one.
function toZip64(zip){
 const bytes=Buffer.from(zip),end=bytes.lastIndexOf(Buffer.from([0x50,0x4b,5,6])),count=bytes.readUInt16LE(end+10),start=bytes.readUInt32LE(end+16),entries=[];
 for(let pos=start,n=0;n<count;n++){
  const name=bytes.readUInt16LE(pos+28),extra=bytes.readUInt16LE(pos+30),comment=bytes.readUInt16LE(pos+32),head=Buffer.from(bytes.subarray(pos,pos+46));
  const field=Buffer.alloc(28);field.writeUInt16LE(1,0);field.writeUInt16LE(24,2);field.writeBigUInt64LE(BigInt(head.readUInt32LE(24)),4);field.writeBigUInt64LE(BigInt(head.readUInt32LE(20)),12);field.writeBigUInt64LE(BigInt(head.readUInt32LE(42)),20);
  for(const at of [20,24,42])head.writeUInt32LE(0xffffffff,at);head.writeUInt16LE(extra+28,30);
  entries.push(Buffer.concat([head,bytes.subarray(pos+46,pos+46+name),field,bytes.subarray(pos+46+name,pos+46+name+extra+comment)]));pos+=46+name+extra+comment;
 }
 const directory=Buffer.concat(entries),record=Buffer.alloc(56),locator=Buffer.alloc(20),classic=Buffer.alloc(22);
 record.writeUInt32LE(0x06064b50,0);record.writeBigUInt64LE(44n,4);record.writeUInt16LE(45,12);record.writeUInt16LE(45,14);record.writeBigUInt64LE(BigInt(count),24);record.writeBigUInt64LE(BigInt(count),32);record.writeBigUInt64LE(BigInt(directory.length),40);record.writeBigUInt64LE(BigInt(start),48);
 locator.writeUInt32LE(0x07064b50,0);locator.writeBigUInt64LE(BigInt(start+directory.length),8);locator.writeUInt32LE(1,16);
 classic.writeUInt32LE(0x06054b50,0);classic.writeUInt16LE(0xffff,8);classic.writeUInt16LE(0xffff,10);classic.writeUInt32LE(0xffffffff,12);classic.writeUInt32LE(0xffffffff,16);
 return Buffer.concat([bytes.subarray(0,start),directory,record,locator,classic]);
}

const LICENSE='Title: Fixture Hall\nAuthor: Test Author\nSource: https://superspl.at/view?id=fixture\nLicense: CC-BY 4.0\nLicense URL: https://creativecommons.org/licenses/by/4.0/\nRequirements: Credit the author.\n';

test('a downloaded streamed SOG zip, classic or ZIP64, is found, extracted into the project and imported with its licence',async t=>{
 const dir=await temporary(t),project=path.join(dir,'project'),{files}=await sogV3LodFixture();await fs.mkdir(project);
 for(const [layout,entries] of [
  ['top level',{...files,'license.txt':strToU8(LICENSE)}],
  ['one folder down',{...Object.fromEntries(Object.entries(files).map(([name,data])=>['Fixture Hall/'+name,data])),'license.txt':strToU8(LICENSE),'__MACOSX/Fixture Hall/._lod-meta.json':strToU8('x')}],
 ]){
  const zip=path.join(dir,layout+'.zip');await fs.writeFile(zip,layout==='one folder down'?toZip64(zipSync(entries)):zipSync(entries));
  const messages=[],result=await extractSogZip({source:zip,projectRoot:project,progress:text=>messages.push(text)});
  assert.match(result.reference,/^assets\/sogs\/[0-9a-f-]{36}\/lod-meta\.json$/,layout);
  assert.equal(result.graph.format,'sog-lod');assert.equal(result.graph.model,'antialiased');assert.equal(result.license,'license.txt');
  const folder=path.join(project,...result.folder.split('/'));
  assert.equal(await fs.readFile(path.join(folder,'license.txt'),'utf8'),LICENSE);
  assert.deepEqual(Buffer.compare(await fs.readFile(path.join(folder,'2_0','quats.webp')),Buffer.from(files['2_0/quats.webp'])),0);
  assert.ok(!(await fs.readdir(folder)).includes('__MACOSX'));
  // Extracted files validate as if the folder had been chosen
  assert.equal((await sogFiles(path.join(folder,'lod-meta.json'))).lodLevels,3);
  assert.ok(messages.some(text=>/Extracting the zip/.test(text)));
 }
 // A single SOG zipped as a folder, and a zipped .sog archive
 const single=Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('0_0/')));
 const metaZip=path.join(dir,'meta.zip');await fs.writeFile(metaZip,zipSync(single));
 assert.match((await extractSogZip({source:metaZip,projectRoot:project})).reference,/\/meta\.json$/);
 const sogZip=path.join(dir,'archive.zip');await fs.writeFile(sogZip,zipSync({'Fixture.sog':await singleSogV3Fixture()}));
 const archived=await extractSogZip({source:sogZip,projectRoot:project});assert.match(archived.reference,/\/Fixture\.sog$/);assert.equal(archived.graph.count,256);assert.equal(archived.license,undefined);
 assert.ok(!(await fs.readdir(project)).some(name=>name.startsWith('.sogs-extract-')));
});

test('a zip that is not a SOG scene, or is unsafe, is refused and leaves nothing behind',async t=>{
 const dir=await temporary(t),project=path.join(dir,'project'),{files}=await sogV3LodFixture();await fs.mkdir(project);
 const empty=async name=>{for(const entry of await fs.readdir(project,{recursive:true}))assert.ok(['assets','assets/sogs',path.join('assets','sogs')].includes(entry),`${name} left ${entry}`);};
 const refuse=async(name,entries,pattern,options)=>{const zip=path.join(dir,name+'.zip');await fs.writeFile(zip,zipSync(entries,options));await assert.rejects(extractSogZip({source:zip,projectRoot:project}),pattern,name);await empty(name);};
 await refuse('photos',{'photo.jpg':strToU8('jpeg'),'readme.txt':strToU8('hello')},new RegExp(NOT_SOG.replace(/[.]/g,'\\.')));
 assert.match(NOT_SOG,/This zip holds no SOG scene/);
 await refuse('too deep',{'a/b/lod-meta.json':files['lod-meta.json']},/holds no SOG scene/);
 await refuse('two scenes',{'one/lod-meta.json':files['lod-meta.json'],'two/lod-meta.json':files['lod-meta.json']},/several streamed SOG scenes/);
 await refuse('traversal',{'lod-meta.json':files['lod-meta.json'],'../evil.webp':strToU8('x')},/Invalid asset filename/);
 await refuse('absolute',{'lod-meta.json':files['lod-meta.json'],'/etc/evil.webp':strToU8('x')},/Invalid asset filename/);
 await refuse('backslash',{'lod-meta.json':files['lod-meta.json'],'..\\evil.webp':strToU8('x')},/Invalid asset filename/);
 await refuse('drive',{'lod-meta.json':files['lod-meta.json'],'C:evil.webp':strToU8('x')},/Unsafe or duplicate zip entry/);
 await refuse('case duplicate',{'lod-meta.json':files['lod-meta.json'],'A.webp':strToU8('x'),'a.webp':strToU8('y')},/Unsafe or duplicate zip entry/);
 await refuse('symlink',{'lod-meta.json':files['lod-meta.json'],'link.webp':[strToU8('/etc/passwd'),{os:3,attrs:(0o120777<<16)>>>0}]},/symbolic link \(link\.webp\)/);
 await refuse('bomb',{'lod-meta.json':files['lod-meta.json'],'0_0/zeros.webp':new Uint8Array(80*1024*1024)},/expands more than 1000 times/,{level:9});
 // Damaged data fails its checksum
 const zip=path.join(dir,'damaged.zip'),bytes=Buffer.from(zipSync(files,{level:0})),at=bytes.indexOf(Buffer.from(files['0_0/quats.webp']).subarray(0,16));bytes[at+20]^=0xff;await fs.writeFile(zip,bytes);
 await assert.rejects(extractSogZip({source:zip,projectRoot:project}),/0_0\/quats\.webp is damaged/);await empty('damaged');
 // A scene that is in the zip but invalid is refused by the SOG checks and removed
 const meta=json(files['0_0/meta.json']);meta.model='mip';
 await refuse('bad model',{...files,'0_0/meta.json':strToU8(JSON.stringify(meta))},/does not know how to draw/);
 // Cancelled
 const abort=new AbortController();abort.abort();const good=path.join(dir,'good.zip');await fs.writeFile(good,zipSync(files));
 await assert.rejects(extractSogZip({source:good,projectRoot:project,signal:abort.signal}),/cancelled/);await empty('cancelled');
 assert.equal(findScene(new Map([['scene/lod-meta.json',{}],['scene/0_0/meta.json',{}]])),'scene/lod-meta.json');
});
