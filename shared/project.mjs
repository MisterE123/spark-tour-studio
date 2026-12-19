import {isSplatReference,sogEntryType,splatEntryName} from './splat-format.mjs';
import {NavigationSettingsSchema} from './navigation-settings.mjs';
import {BrandingSchema,brandingReferences,validateBrandingUrls} from './branding.mjs';
import {normalizeBubbleContent,bubblePageIds,publicationPages,generatedContentId} from './authoring.mjs';
import {BubbleSettingsSchema,SceneBubbleSettingsSchema} from './bubbles.mjs';
import {AppearanceSchema,BubbleStyleSchema,ColorSchema,recentColorLimit} from './appearance.mjs';
import { z } from 'zod';
import {ViewControlsSchema} from './viewpoints.mjs';
import {CollisionAuthoringSchema} from './collision-selection.mjs';
import {newTourPerformance,PerformanceLibrarySchema,ScenePerformanceSettingsSchema,ViewpointPerformanceSettingsSchema} from './performance.mjs';
import {RichTextSchema,richTextReferences,renderRichText,resolveRichReference,resolveContentResource,normalizeContentReference,normalizeContentResource,isContentNavigationReference} from './rich-text.mjs';
const finite = z.number().finite();
const vec = z.tuple([finite, finite, finite]);
const transform = z.object({ position: vec, rotation: vec, scale: finite.positive() });
const ref = z.string().refine(s => !s || ((!/^[a-z][a-z0-9+.-]*:/i.test(s)||/^https?:\/\//i.test(s)) && !s.startsWith('/') && !s.includes('\\') && !s.split('/').includes('..')), 'Use a relative asset path or HTTP(S) URL');
const id = z.string().regex(/^[a-zA-Z0-9_-]+$/, 'Use letters, digits, underscores or hyphens');
const mode = z.enum(['jumps','fly','explore']);
const audio = z.object({source:ref,loop:z.boolean().default(false),volume:finite.min(0).max(1).default(1)});
const sceneLink=z.object({id,label:z.string().min(1).max(120),sceneId:id,viewpointId:id.optional()});
const extendedDescription=z.object({enabled:z.boolean().default(true),richText:RichTextSchema,links:z.array(sceneLink).max(20).default([])});
const viewpoint = z.object({creationOrder:finite.int().min(0).optional(),performance:ViewpointPerformanceSettingsSchema.optional(),vrScale:finite.min(.01).max(100).optional(),extendedDescription:extendedDescription.optional(),...ViewControlsSchema.shape, listed:z.boolean().optional(), description:z.string().max(4000).optional(), audio:audio.optional(), thumbnail:z.string().regex(/^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/).max(300000).optional(), stereoThumbnail:ref.optional(), id, name:z.string(), position:vec, rotation:vec });
const typedViewpoint=viewpoint.refine(v=>v.type!=='orbit'||!!v.orbit,'Orbit views need orbit geometry').refine(v=>v.type!=='slider'||!!v.slider,'Slider views need plane geometry');
const block = z.object({ type:z.enum(['text','image','link','embed']), text:z.string(), url:ref, richText:RichTextSchema.optional() });
const page = z.object({ id, title:z.string(), html:ref, blocks:z.array(block), objectSog:z.string().max(4096).optional() });
const hotspot = BubbleStyleSchema.extend({ createdAt:finite.int().min(0).optional(), size:finite.min(0).max(4).optional(), id, label:z.string(), position:vec, kind:z.enum(['page','scene','viewpoint']), target:z.string(), viewpoint:z.string().optional() });
const backgroundColor=ColorSchema;
export const BackgroundSchema=z.discriminatedUnion('type',[z.object({type:z.literal('solid'),color:backgroundColor,topColor:backgroundColor.optional(),bottomColor:backgroundColor.optional()}),z.object({type:z.literal('panorama'),source:ref,yawDegrees:finite.min(-360).max(360).default(0)}),z.object({type:z.literal('splat'),source:ref,transform})]);
const scene = z.object({performance:ScenePerformanceSettingsSchema.optional(),bubbles:SceneBubbleSettingsSchema.optional(),speedMultiplier:finite.min(.05).max(20).optional(),vrScale:finite.min(.01).max(100).optional(), collisionAuthoring:CollisionAuthoringSchema.optional(), background:BackgroundSchema.optional(), walkHeight:finite.min(1).max(2.4).optional(), walkStepHeight:finite.min(0).max(1).optional(), audio:audio.optional(), id, name:z.string(), source:ref, thumbnail:ref, thumbnailMode:z.enum(['starting-view','custom']).optional(), stereoThumbnail:ref.optional(), transform, collider:ref, colliderTransform:transform, modes:z.array(mode), entry:z.string(), walkStart:z.string(), viewpoints:z.array(typedViewpoint), hotspots:z.array(hotspot) });
export const ProjectSchema = z.object({ recentColors:z.array(ColorSchema).max(recentColorLimit).optional(), branding:BrandingSchema.optional(),navigation:NavigationSettingsSchema.optional(),appearance:AppearanceSchema.optional(), bubbles:BubbleSettingsSchema.optional(), performance:PerformanceLibrarySchema.optional(), version:z.literal(1), title:z.string().min(1), description:z.string(), cover:ref, startScene:z.string(), scenes:z.array(scene), pages:z.array(page), assetNames:z.record(z.string().max(8192),z.string().max(200)).optional() }).transform(p=>{if(p.assetNames&&!Object.keys(p.assetNames).length)delete p.assetNames;return normalizeBubbleContent(p);});
export const HostingSchema = z.object({ assetBaseUrl:ref.default('./'), collisionBaseUrl:ref.optional(), sceneUrls:z.record(z.string(),ref).default({}) });
export function identity(){return {position:[0,0,0],rotation:[0,0,0],scale:1};}
/** The project File → New project writes: a blank tour with automatic detail on. */
export function newTourProject(){return {...blankProject(),performance:newTourPerformance()};}
export function blankProject(){return {version:1,title:'Untitled tour',description:'A new perspective. A place to explore.',cover:'',startScene:'',scenes:[],pages:[]};}
export function newScene(id,name,source){return {id,name,source,thumbnail:'',transform:identity(),collider:'',colliderTransform:identity(),modes:['jumps','fly'],entry:'start',walkStart:'start',viewpoints:[{id:'start',name:'Starting view',position:[0,1.7,3],rotation:[0,0,0]}],hotspots:[]};}
export function validateProject(value){
 const parsed=ProjectSchema.safeParse(value); if(!parsed.success)return parsed.error.issues.map(i=>`${i.path.join('.')}: ${i.message}`);
 const p=parsed.data, errors=validateBrandingUrls(p.branding);
 const unique=(items,label)=>{const ids=new Set();for(const x of items){if(ids.has(x.id))errors.push(`Duplicate ${label}: ${x.id}`);ids.add(x.id);}};
 unique(p.scenes,'scene');unique(p.pages,'page');
 if(!p.scenes.length)errors.push('Add at least one scene.');
 if(!p.scenes.some(s=>s.id===p.startScene))errors.push('Choose a valid starting scene.');
 const activePages=bubblePageIds(p);
 for(const page of p.pages)if(activePages.has(page.id)&&page.objectSog!==undefined&&!objectSogReference(page.objectSog))errors.push(`“${page.title}”: choose a standalone .sog file or enter an HTTPS .sog URL for the object inspector.`);
 for(const s of p.scenes){
  unique(s.viewpoints,`${s.name} viewpoint`);unique(s.hotspots,`${s.name} bubble`);
  if(!s.modes.length)errors.push(`${s.name}: enable at least one navigation mode.`);
  if(s.background&&s.background.type!=='solid'){if(!s.background.source)errors.push(`${s.name}: choose a background asset.`);if(s.background.type==='splat'&&s.background.source&&!isSplatReference(s.background.source))errors.push(`${s.name}: background splat must be a SOG, Streamed SOG or retained RAD asset.`);}
  if(!s.source)errors.push(`${s.name}: choose a splat source.`);
  if(s.source && !isSplatReference(s.source))errors.push(`${s.name}: source must be .sog, meta.json, lod-meta.json or a retained .rad asset.`);
  if(s.collider&&!/\.(?:glb|collision\.json|voxel\.json)(?:[?#]|$)/i.test(s.collider))errors.push(`${s.name}: collision must be a .voxel.json, .collision.json or GLB asset.`);
  if(!s.viewpoints.some(v=>v.id===s.entry))errors.push(`${s.name}: missing entry viewpoint.`);
  if(s.modes.includes('explore')&&(!s.collider||!s.viewpoints.some(v=>v.id===s.walkStart)))errors.push(`${s.name}: Walk needs a collider and walking start.`);
  for(const v of s.viewpoints){unique(v.extendedDescription?.links||[],`${s.name} ${v.name} scene button`);for(const link of v.extendedDescription?.links||[]){const target=p.scenes.find(t=>t.id===link.sceneId);if(!target)errors.push(`${s.name}: view “${v.name}” has a broken scene button.`);else if(link.viewpointId&&!target.viewpoints.some(t=>t.id===link.viewpointId))errors.push(`${s.name}: view “${v.name}” has a missing destination viewpoint.`);}}
  for(const h of s.hotspots){const targets=h.kind==='page'?p.pages:h.kind==='scene'?p.scenes:s.viewpoints;if(!targets.some(t=>t.id===h.target))errors.push(`${s.name}: bubble “${h.label}” ${h.kind==='page'?'is missing its content':`has a broken ${h.kind==='scene'?'scene':'viewpoint'} link`}.`);if(h.kind==='scene'&&h.viewpoint&&!p.scenes.find(t=>t.id===h.target)?.viewpoints.some(v=>v.id===h.viewpoint))errors.push(`${s.name}: destination viewpoint is missing.`);}
 }
 return errors;
}
export function assetUrl(ref,base){return new URL(ref,base).href;}
export function sceneUrl(scene,hosting,base){const override=hosting.sceneUrls?.[scene.id];return override?new URL(override,base).href:new URL(scene.source,new URL(hosting.assetBaseUrl||'./',base)).href;}
export function colliderUrl(scene,hosting,base){return new URL(scene.collider,new URL(hosting.collisionBaseUrl||'./',base)).href;}
function deliveryReference(source,base){const root='https://spark-tour.local/';for(const ref of [source,base])if(ref&&!/^https?:\/\//i.test(ref)){let name;try{name=decodeURIComponent(ref.split(/[?#]/)[0]);}catch{throw Error('Invalid asset URL encoding.');}if(name.startsWith('/')||/[\u0000-\u001f\u007f\\]/.test(name)||name.split('/').includes('..'))throw Error('Asset URL escapes its folder.');}const url=new URL(source,new URL(base||'./',root));return url.origin===new URL(root).origin?url.pathname.slice(1)+url.search+url.hash:url.href;}
export function collisionReference(source,hosting={}){return source?deliveryReference(source,hosting.collisionBaseUrl):'';}
// Resolve splat delivery exactly as the viewer does, independently of app/media URLs.
export function splatReference(source,hosting={},override=false){return source?deliveryReference(source,override?'./':hosting.assetBaseUrl):'';}
// Inspector objects travel with their page content. Their relative paths use
// the tour's own base, independently of scene and collision CDN settings.
export function objectSogReference(source){
 const ref=normalizeContentResource(source);
 if(sogEntryType(splatEntryName(ref))!=='archive')return '';
 if(/^https?:\/\//i.test(ref)){
  const url=new URL(ref);
  return url.protocol==='https:'&&!url.username&&!url.password?ref:'';
 }
 const pathname=decodeURIComponent(ref.split(/[?#]/)[0]);
 return /^[a-z]:/i.test(pathname)?'':ref;
}
function contentAssetReferences(page){const html=normalizeContentResource(page.html);return html?[html]:page.blocks.flatMap(block=>{if(block.type==='text')return block.richText?richTextReferences(block.richText).filter(r=>r.kind==='image'||(!/^https?:/i.test(r.ref)&&!isContentNavigationReference(r.ref))).map(r=>r.ref):[];const ref=block.type==='link'?normalizeContentReference(block.url):normalizeContentResource(block.url);return ref&&!isContentNavigationReference(ref)&&(block.type==='image'||!/^https?:/i.test(ref))?[ref]:[];});}
export function allReferences(p,hosting={}){return [...brandingReferences(p),p.cover,...p.scenes.flatMap(s=>[splatReference(hosting.sceneUrls?.[s.id]||s.source,hosting,!!hosting.sceneUrls?.[s.id]),s.background?.type==='splat'?splatReference(s.background.source,hosting):s.background?.type==='panorama'?s.background.source:'',collisionReference(s.collider,hosting),s.thumbnailMode==='starting-view'?'':s.thumbnail,s.stereoThumbnail,s.audio?.source,...s.viewpoints.flatMap(v=>[v.audio?.source,v.stereoThumbnail,...(v.extendedDescription?richTextReferences(v.extendedDescription.richText).filter(r=>r.kind==='image'||(!/^https?:/i.test(r.ref)&&!isContentNavigationReference(r.ref))).map(r=>r.ref):[])])]),...publicationPages(p).flatMap(page=>[objectSogReference(page.objectSog),...contentAssetReferences(page)])].filter(ref=>ref&&!generatedContentId(p,ref));}
export function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
export function renderPage(page){
 const esc=escapeHtml;
 const blocks=page.blocks.map(block=>{
  if(block.type==='text')return block.richText?renderRichText(block.richText,'../'):`<p>${esc(block.text)}</p>`;
  const url=block.type==='link'?resolveRichReference(block.url,'../'):resolveContentResource(block.url,'../');
  if(block.type==='image')return url?`<figure><img src="${esc(url)}" alt="${esc(block.text)}"><figcaption>${esc(block.text)}</figcaption></figure>`:block.text?`<p>${esc(block.text)}</p>`:'';
  if(block.type==='link')return url?`<p><a target="_blank" rel="noopener noreferrer" href="${esc(url)}">${esc(block.text||normalizeContentReference(block.url))}</a></p>`:block.text?`<p>${esc(block.text)}</p>`:'';
  return url?`<iframe title="${esc(block.text||'Embedded content')}" src="${esc(url)}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" allow="fullscreen"></iframe>`:block.text?`<p>${esc(block.text)}</p>`:'';
 }).join('');
 return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(page.title)}</title><style>body{font:18px/1.65 system-ui;background:#f7f9fb;color:#263b46;padding:24px;max-width:850px;margin:auto}h1,h2,h3{line-height:1.2}figure{margin:1em 0}img,iframe{width:100%;border:0;border-radius:12px}iframe{height:400px}a{color:#426e8a}p{white-space:pre-wrap}blockquote{border-left:3px solid currentColor;margin:1em 0;padding-left:1em}code{font-size:.9em}</style><h1>${esc(page.title)}</h1>${blocks}</html>`;
}
