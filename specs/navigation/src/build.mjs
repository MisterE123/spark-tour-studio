// Builds ../mockup.html, a single self-contained file, from template.html, mockup.css and mockup.js.
// The icon paths are read from the viewer's own icon set so the mockup shows the real glyphs.
//   node specs/navigation/src/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../../..');
const read=file=>fs.readFileSync(path.join(here,file),'utf8');
const symbols=fs.readFileSync(path.join(root,'src/material-symbols.ts'),'utf8'),bubbles=fs.readFileSync(path.join(root,'src/bubble-icons.ts'),'utf8');
const direct=name=>symbols.match(new RegExp(`[\\s,{]${name}:\\s*['"]([^'"]+)['"]`))?.[1];
const bubble=name=>bubbles.match(new RegExp(`"${name}":\\s*"([^"]+)"`))?.[1];
const alias={chat_info:'info',photo:'viewpoint',image_arrow_up:'scene'};
const wanted=['photo','image_arrow_up','chat_info','directions_walk','drone','home','help','settings','head_mounted_device','close','chevron_left','chevron_right','expand_less','expand_more','more_horiz','center_focus_strong','visibility','swap_vert','schedule','error','refresh','check_circle','search','arrow_upward','arrow_downward','open_with','menu'];
const icons={};
for(const name of wanted){const d=alias[name]?bubble(alias[name]):direct(name);if(!d)throw Error('Icon not found: '+name);icons[name]=d;}
const html=read('template.html').replace('/*CSS*/',()=>read('mockup.css')).replace('/*JS*/',()=>read('mockup.js').replace('/*ICONS*/{}',()=>JSON.stringify(icons)));
if(/https?:\/\//.test(html.replace(/http:\/\/www\.w3\.org\/[0-9a-z/]+/g,'')))throw Error('The mockup must not name any network address.');
fs.writeFileSync(path.join(here,'../mockup.html'),html);
console.log('mockup.html',Math.round(html.length/1024)+' kB',Object.keys(icons).length+' icons');
