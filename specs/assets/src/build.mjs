// Builds ../mockup.html, one self-contained file, from template.html, mockup.css and mockup.js.
// The icon paths are read from the editor's own icon set (src/material-symbols.ts, src/bubble-icons.ts) so the
// mockup shows the real glyphs; five simple glyphs the editor does not have yet are drawn here (marked "new").
//   node specs/assets/src/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../../..');
const read=file=>fs.readFileSync(path.join(here,file),'utf8');
const symbols=fs.readFileSync(path.join(root,'src/material-symbols.ts'),'utf8'),bubbles=fs.readFileSync(path.join(root,'src/bubble-icons.ts'),'utf8');
const direct=name=>symbols.match(new RegExp(`[\\s,{]${name}:\\s*['"]([^'"]+)['"]`))?.[1];
const bubble=name=>bubbles.match(new RegExp(`"${name}":\\s*"([^"]+)"`))?.[1];
const alias={chat_info:'info',photo:'viewpoint',image_arrow_up:'scene'};
const wanted=['add','folder_open','search','more_horiz','edit','content_copy','delete','refresh','error','check_circle','close','undo','redo','save','ios_share','settings','schedule','view_in_ar','panorama','volume_up','code','link','add_photo_alternate','photo_camera','center_focus_strong','chevron_right','expand_more','expand_less','arrow_upward','arrow_downward','directions_walk','drone','tune','menu','visibility','help','image_arrow_up','chat_info','photo'];
const icons={};
for(const name of wanted){const d=alias[name]?bubble(alias[name]):direct(name);if(!d)throw Error('Icon not found: '+name);icons[name]=d;}
// new: glyphs for kinds the editor has no icon for yet (simple shapes, drawn for this design)
const dot=(x,y)=>`M${x-48} ${y}a48 48 0 1 0 96 0a48 48 0 1 0 -96 0Z`;
Object.assign(icons,{
 video:'M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm0-80h640v-480H160v480Zm240-80 240-160-240-160v320Z',
 doc:'M240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520ZM320-280h320v-80H320v80Zm0-160h320v-80H320v80Z',
 image:'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Zm40-80h480L570-480 450-320l-90-120-120 160Z',
 flag:'M200-120v-680h360l16 80h224v400H520l-16-80H280v280h-80Z',
 grip:[380,580].flatMap(x=>[-680,-480,-280].map(y=>dot(x,y))).join(''),
});
const html=read('template.html').replace('/*CSS*/',()=>read('mockup.css')).replace('/*JS*/',()=>read('mockup.js').replace('/*ICONS*/{}',()=>JSON.stringify(icons)));
if(/https?:\/\//.test(html.replace(/http:\/\/www\.w3\.org\/[0-9a-z/]+/g,'')))throw Error('The mockup must not name any network address.');
fs.writeFileSync(path.join(here,'../mockup.html'),html);
console.log('mockup.html',Math.round(html.length/1024)+' kB',Object.keys(icons).length+' icons');
