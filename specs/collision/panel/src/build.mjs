// Builds the two self-contained mockups beside this folder.
// visuals.html: visuals.js bundled with Three.js from the repo's node_modules.
// mockup.html: the panel mockup with its backdrop pictures inlined.
//   node specs/collision/panel/src/build.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const here=path.dirname(fileURLToPath(import.meta.url));
const result=await build({entryPoints:[path.join(here,'visuals.js')],bundle:true,format:'esm',minify:true,write:false,target:'es2022',legalComments:'none'});
const code=result.outputFiles[0].text.replaceAll('</script','<\\/script');
const template=await fs.readFile(path.join(here,'visuals.template.html'),'utf8');
const version=JSON.parse(await fs.readFile(path.join(here,'../../../../node_modules/three/package.json'),'utf8')).version;
const page=template.replace('/*BUNDLE*/',()=>'\n// Three.js r'+version+' (MIT) and the mockup, bundled by src/build.mjs.\n'+code);
await fs.writeFile(path.join(here,'..','visuals.html'),page);
console.log('visuals.html',(page.length/1024).toFixed(0)+' kB');

let panel=await fs.readFile(path.join(here,'mockup.template.html'),'utf8');
for(const name of ['empty','area','leftout','rotate'])panel=panel.replace(`/*BACKDROP_${name.toUpperCase()}*/`,'data:image/jpeg;base64,'+(await fs.readFile(path.join(here,`backdrop-${name}.jpg`))).toString('base64'));
await fs.writeFile(path.join(here,'..','mockup.html'),panel);
console.log('mockup.html',(panel.length/1024).toFixed(0)+' kB');
