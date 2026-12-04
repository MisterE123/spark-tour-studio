import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import crypto from 'node:crypto';import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';import {radFixture} from './fixtures.mjs';
const require=createRequire(import.meta.url),{exportTour}=require('../desktop/export.cjs'),{brandIndexHtml}=require('../desktop/branding.cjs');
const placeholderTitle='A new perspective.',placeholderLead='Explore places as if you were there.';
function meta(html,name,property=false){const match=html.match(new RegExp(`<meta\\s+${property?'property':'name'}="${name}" content="([^"]*)"`,'i'));return match?match[1]:'';}
function attr(html,re){const match=html.match(re);return match?match[1]:'';}
async function fileHashes(root){const out={};async function walk(dir,rel=''){for(const name of await fs.readdir(dir)){const file=path.join(dir,name),stat=await fs.stat(file),key=rel?rel+'/'+name:name;if(stat.isDirectory())await walk(file,key);else out[key]=crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');}}await walk(root);return out;}
async function fixture(root){const projectRoot=path.join(root,'project'),dist=path.join(root,'dist'),launcher=path.join(root,'launcher.exe');for(const folder of [path.join(projectRoot,'media'),path.join(dist,'assets'),path.join(dist,'licenses')])await fs.mkdir(folder,{recursive:true});await fs.writeFile(path.join(projectRoot,'main.rad'),radFixture().rad);await fs.writeFile(path.join(projectRoot,'media','cover.jpg'),'cover-bytes');await fs.writeFile(path.join(projectRoot,'media','logo.svg'),'<svg/>');await fs.writeFile(launcher,'launcher');await fs.writeFile(path.join(dist,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><title>Virtual tour</title><script type="module" src="./assets/viewer.js"></script></head><body><div id="root"></div></body></html>');await fs.writeFile(path.join(dist,'assets/viewer.js'),'// bundled viewer');const project=blankProject();project.title='Harbor Lights';project.description='Walk the quay at dusk. See https://harbor.example/guide for hours.';project.cover='media/cover.jpg';project.appearance={glassShade:.4};project.scenes=[newScene('one','One','main.rad')];project.startScene='one';project.branding={name:'Harbor Trust',website:'https://harbor.example/',logo:'media/logo.svg',metaDescription:'An evening walk along the harbor.',themeColor:'#203040',footer:'© Harbor Trust',showStudioCredit:true};return {project,projectRoot,dist,launcher,hosting:{assetBaseUrl:'./',sceneUrls:{}},sources:{}};}

test('exported index.html carries the tour welcome, sharing tags and noscript without running scripts',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'tour-welcome-export-'));
 try{
  const f=await fixture(root),output=path.join(root,'site');
  await exportTour({...f,destination:output,portable:true,omitSplats:false,websiteOnly:true});
  const html=await fs.readFile(path.join(output,'index.html'),'utf8');
  assert.match(html,/<title>Harbor Lights<\/title>/);
  assert.equal(meta(html,'description'),'An evening walk along the harbor.');
  assert.equal(meta(html,'theme-color'),'#203040');
  assert.equal(meta(html,'og:title',true),'Harbor Lights');
  assert.equal(meta(html,'og:description',true),'An evening walk along the harbor.');
  assert.equal(meta(html,'og:image',true),'media/cover.jpg');
  assert.equal(meta(html,'twitter:title'),'Harbor Lights');
  assert.match(html,/<style id="tour-welcome-css">/);
  assert.match(html,/<div id="tour-welcome"[^>]*style="[^"]*--glass-strong:rgba\(0,0,0,0\.4\)/);
  assert.match(html,/<h1>Harbor Lights<\/h1>/);
  assert.match(html,/class="lead">Walk the quay at dusk\. See <a href="https:\/\/harbor\.example\/guide" target="_blank" rel="noopener noreferrer">https:\/\/harbor\.example\/guide<\/a> for hours\.<\/p>/);
  assert.match(html,/class="tour-identity"/);
  assert.match(html,/Harbor Trust/);
  assert.match(html,/background-image:url\("media\/cover\.jpg"\)/);
  assert.match(html,/<noscript id="tour-noscript">Harbor Lights<\/noscript>/);
  assert.ok(!html.includes(placeholderTitle),html);
  assert.ok(!html.includes(placeholderLead));
  assert.ok(!html.includes('Virtual tour')||html.indexOf('Virtual tour')>html.indexOf('Harbor Lights'));
  assert.ok(!/\bVirtual tour\b/.test(html.replace(/<script[\s\S]*?<\/script>/gi,'').match(/<title>[^<]+<\/title>/)?.[0]||''));
  assert.match(html,/<div id="root"><\/div>/);
  assert.match(html,/src="\.\/assets\/viewer\.js"/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('project text is escaped in the static welcome and cannot inject markup',()=>{
 const html=brandIndexHtml('<html><head><title>Old</title></head><body><div id="root"></div></body></html>',{
  title:'</h1><script>alert(1)</script><h1>',description:'Hi <img src=x onerror=alert(2)> and https://ok.example/a',
  cover:'javascript:alert(3)',branding:{name:'<b onclick="alert(4)">Brand',logo:'javascript:evil',website:'javascript:alert(5)',footer:'</p><script>alert(6)</script>',themeColor:'#112233',showStudioCredit:false},appearance:{glassShade:1}
 });
 assert.equal((html.match(/id="tour-welcome"/g)||[]).length,1);
 assert.equal((html.match(/id="tour-welcome-css"/g)||[]).length,1);
 assert.ok(!html.includes('<script>'));
 assert.ok(!html.includes('javascript:'));
 assert.ok(!html.includes('<img src=x'));
 assert.ok(!/onclick\s*=\s*["']/.test(html));
 assert.match(html,/<h1>&lt;\/h1&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;&lt;h1&gt;<\/h1>/);
 assert.match(html,/Hi &lt;img src=x onerror=alert\(2\)&gt; and <a href="https:\/\/ok\.example\/a"/);
 assert.match(html,/&lt;b onclick=&quot;alert\(4\)&quot;&gt;Brand/);
 assert.match(html,/<footer class="tour-footer"><p>&lt;\/p&gt;&lt;script&gt;alert\(6\)&lt;\/script&gt;<\/p>/);
 assert.ok(!html.includes('background-image')||!html.includes('javascript'));
 assert.ok(!html.includes(placeholderTitle));
 const again=brandIndexHtml(html,{title:'Second pass',description:'Only once'});
 assert.equal((again.match(/id="tour-welcome"/g)||[]).length,1);
 assert.equal((again.match(/<title>/g)||[]).length,1);
 assert.match(again,/<h1>Second pass<\/h1>/);
 assert.ok(!again.includes('</h1><script>alert(1)</script>'));
});

test('republishing after a title change rewrites only index.html and the configuration',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'tour-welcome-retitle-'));
 try{
  const f=await fixture(root),first=path.join(root,'site-a'),second=path.join(root,'site-b');
  await exportTour({...f,destination:first,portable:true,omitSplats:false,websiteOnly:true});
  const before=await fileHashes(first);
  f.project.title='Harbor Lights at Night';
  await exportTour({...f,destination:second,portable:true,omitSplats:false,websiteOnly:true});
  const after=await fileHashes(second);
  const changed=Object.keys({...before,...after}).filter(key=>before[key]!==after[key]).sort();
  assert.deepEqual(changed,['config/tour.json','index.html']);
  const html=await fs.readFile(path.join(second,'index.html'),'utf8');
  assert.match(html,/<title>Harbor Lights at Night<\/title>/);
  assert.match(html,/<h1>Harbor Lights at Night<\/h1>/);
  assert.equal(JSON.parse(await fs.readFile(path.join(second,'config/tour.json'),'utf8')).title,'Harbor Lights at Night');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});