const fs=require('node:fs/promises'),path=require('node:path');
const {normalizeBrandingWebUrl}=require('../shared/branding-url.mjs');
const {linkifyDescription}=require('../shared/description-links.mjs');
const studioCreditUrl='https://studio.chesapeakeperspectives.com/';
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const text=value=>typeof value==='string'?value.trim():'';
function safeUrl(value){value=text(value);if(!value||/[\u0000-\u001f\u007f]/.test(value)||value.includes('\\'))return '';try{const url=new URL(value,'https://tour.local/');if(!['http:','https:'].includes(url.protocol))return '';return value;}catch{return '';}}
function cssUrl(value){const href=safeUrl(value);return href?'url("'+href.replace(/\\/g,'\\\\').replace(/"/g,'\\22 ')+'")':'';}
function tourBranding(project={}){const b=project.branding&&typeof project.branding==='object'?project.branding:{};return {
 name:text(b.name)||text(project.title)||'Virtual tour',title:text(b.tabTitle)||text(project.title)||text(b.name)||'Virtual tour',
 description:text(b.metaDescription)||text(project.description),website:normalizeBrandingWebUrl(b.website),
 logo:safeUrl(b.logo),favicon:safeUrl(b.favicon),socialImage:safeUrl(b.socialImage)||safeUrl(project.cover),publicUrl:normalizeBrandingWebUrl(b.publicUrl),
 footer:text(b.footer),themeColor:/^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(b.themeColor||'')?b.themeColor:'',showStudioCredit:b.showStudioCredit!==false
};}
function visibleBranding(project={}){const b=project.branding&&typeof project.branding==='object'?project.branding:{};return {
 name:text(b.name),website:normalizeBrandingWebUrl(b.website),logo:safeUrl(b.logo),footer:typeof b.footer==='string'?b.footer:'',showStudioCredit:b.showStudioCredit!==false
};}
function glassVars(appearance){const shade=Number.isFinite(appearance?.glassShade)?Math.min(1,Math.max(0,appearance.glassShade)):.26,alpha=value=>Math.round(value*1000)/1000;return `--glass:rgba(0,0,0,${alpha(shade*.46)});--glass-strong:rgba(0,0,0,${alpha(shade)});--panel:rgba(0,0,0,${alpha(shade*.92)})`;}
// `startPicture`: the starting scene's picture from shared/viewpoints.mjs scenePicture (issue #44), so the welcome
// shell shows what the viewer's welcome shows. Without it (older callers), the same rule is followed here.
function coverUrl(project,startPicture){const direct=safeUrl(project?.cover);if(direct)return direct;if(typeof startPicture==='string')return safeUrl(startPicture);const scenes=Array.isArray(project?.scenes)?project.scenes:[];const start=scenes.find(s=>s.id===project.startScene)||scenes[0];if(!start)return '';const custom=start.thumbnailMode==='custom'||(!start.thumbnailMode&&start.thumbnail);const views=Array.isArray(start.viewpoints)?start.viewpoints:[];const thumb=(custom&&start.thumbnail)||views.find(v=>v.id===start.entry)?.thumbnail||views.find(v=>v.listed!==false&&v.thumbnail)?.thumbnail||'';return safeUrl(thumb);}
function linkedHtml(value){return linkifyDescription(value).map(part=>part.type==='link'?`<a href="${escapeHtml(part.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part.text)}</a>`:escapeHtml(part.text)).join('');}
const welcomeCss=[
 'html{color-scheme:dark}html,body{margin:0;background:linear-gradient(145deg,#aaa,#656565);color:#f5f5f5;font-family:Inter,"Segoe UI",system-ui,sans-serif}',
 '#tour-welcome{position:fixed;inset:0;z-index:2;height:100dvh;overflow:hidden;font-family:Inter,"Segoe UI",system-ui,sans-serif;font-synthesis:none;font-size:13px;color-scheme:dark;color:#f5f5f5;background:#7b7b7b;--glass:rgba(0,0,0,.12);--glass-strong:rgba(0,0,0,.26);--panel:rgba(0,0,0,.24);--control:rgba(255,255,255,.08);--border:rgba(255,255,255,.28);--muted:#dedede;--accent:#f0f0f0;--shine:inset 0 1px 0 rgba(255,255,255,.28);--blur:blur(20px) saturate(1.1)}',
 '#tour-welcome[hidden]{display:none!important;pointer-events:none!important}',
 '#tour-welcome *{box-sizing:border-box}',
 '#tour-welcome a{color:inherit;text-decoration:underline;text-underline-offset:3px}',
 '#tour-welcome h1,#tour-welcome p{margin-top:0}',
 '#tour-welcome .title-screen{position:absolute;inset:0;display:grid;grid-template-columns:.95fr 1.05fr;align-items:center;gap:clamp(18px,4vw,60px);padding:clamp(20px,4vw,64px);background:transparent;overflow:auto}',
 '#tour-welcome .title-copy{padding:clamp(24px,3vw,44px);align-self:center;z-index:1;max-height:calc(100dvh - 80px);overflow:auto;border-radius:17px;border:1px solid var(--border);background:linear-gradient(145deg,#ffffff10,#ffffff00),var(--glass-strong);box-shadow:var(--shine),0 18px 60px #0003;backdrop-filter:var(--blur);min-width:0;width:100%}',
 // Glass scrollbars: a scoped copy of src/glass-scrollbars.css (the welcome page shows before the viewer's own styles load).
 '@property --glass-scrollbar-lit{syntax:"<integer>";inherits:false;initial-value:0}@media not (forced-colors:active){#tour-welcome ::-webkit-scrollbar{width:11px;height:11px;background:transparent}#tour-welcome ::-webkit-scrollbar-track,#tour-welcome ::-webkit-scrollbar-track-piece{background:transparent;border:0;box-shadow:none}#tour-welcome ::-webkit-scrollbar-track:vertical{margin-block:11px}#tour-welcome ::-webkit-scrollbar-track:horizontal{margin-inline:11px}#tour-welcome ::-webkit-scrollbar-button{display:none;width:0;height:0}#tour-welcome ::-webkit-scrollbar-corner{background:transparent}#tour-welcome ::-webkit-scrollbar-thumb{min-height:28px;min-width:28px;border:3px solid transparent;border-radius:999px;background-clip:padding-box;background-color:rgba(255,255,255,.45);box-shadow:inset 0 0 0 1px rgba(0,0,0,.6)}#tour-welcome :hover::-webkit-scrollbar-thumb,#tour-welcome :focus-visible::-webkit-scrollbar-thumb{background-color:rgba(255,255,255,.6)}#tour-welcome :where(:hover,:focus-visible){--glass-scrollbar-lit:1}#tour-welcome ::-webkit-scrollbar-thumb:hover,#tour-welcome ::-webkit-scrollbar-thumb:active{border-width:2px;background-color:rgba(255,255,255,.76)}@supports not selector(::-webkit-scrollbar){#tour-welcome *{scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.6) transparent}}}',
 '#tour-welcome .title-copy h1{font-size:clamp(40px,5vw,72px);font-weight:350;letter-spacing:-2.5px;line-height:1.05;margin-bottom:24px}',
 '#tour-welcome .lead{font-size:17px;line-height:1.8;color:var(--muted);max-width:470px;white-space:pre-wrap;overflow-wrap:anywhere;word-break:normal}',
 '#tour-welcome .lead a{overflow-wrap:anywhere;word-break:break-word;text-decoration-thickness:1px;text-underline-offset:3px}',
 '#tour-welcome .title-art{position:relative;overflow:hidden;background:radial-gradient(ellipse at 50% 50%,#ffffff18,transparent 70%);background-size:cover;background-position:center}',
 '#tour-welcome .title-backdrop{position:fixed;inset:0;background-size:cover;background-position:center;pointer-events:none}',
 '#tour-welcome .orb{position:absolute;border-radius:50%;opacity:.4;background:repeating-radial-gradient(circle at 30% 40%,#ffffff88 0px,#ffffff22 1px,transparent 3px,transparent 7px)}',
 '#tour-welcome .orb-one{width:390px;height:390px;top:18%;left:10%;transform:rotate(-30deg) scaleY(.9)}',
 '#tour-welcome .orb-two{width:250px;height:250px;top:38%;left:35%}',
 '#tour-welcome .orbit{position:absolute;width:600px;height:200px;border:1px solid #ffffff55;left:-3%;top:36%;border-radius:50%;transform:rotate(-40deg)}',
 '#tour-welcome .title-side{position:relative;z-index:1;min-height:0}',
 '#tour-welcome .tour-identity{margin-bottom:20px;min-width:0}',
 '#tour-welcome .tour-identity>div,#tour-welcome .tour-identity>a{display:flex;align-items:center;gap:12px;min-width:0;text-decoration:none}',
 '#tour-welcome .tour-brand-logo{display:block;max-width:160px;max-height:56px;width:auto;height:auto;object-fit:contain;flex:none}',
 '#tour-welcome .tour-identity span{font-size:14px;line-height:1.4;letter-spacing:.4px;overflow-wrap:anywhere}',
 '#tour-welcome .tour-footer{margin-top:28px;font-size:11px;line-height:1.6;color:var(--muted);overflow-wrap:anywhere}',
 '#tour-welcome .tour-footer p{margin:0 0 8px;white-space:pre-wrap}',
 '#tour-welcome .studio-credit{font-size:10px;opacity:.72;text-decoration-thickness:1px}',
 '@media(max-width:1100px){#tour-welcome .title-copy{padding:35px}}',
 '@media(max-width:700px){#tour-welcome .title-screen{grid-template-columns:1fr;align-items:start;padding:20px;gap:18px;grid-template-rows:auto auto;overflow:auto}#tour-welcome .title-copy{padding:35px 28px;align-self:start;max-height:none;overflow:visible}#tour-welcome .title-copy h1{font-size:48px}}'
].join('');
function welcomeMarkup(project,startPicture){const brand=visibleBranding(project),title=typeof project?.title==='string'?project.title:'',description=typeof project?.description==='string'?project.description:'',cover=coverUrl(project,startPicture),art=cover?` style="background-image:${cssUrl(cover)}"`:'',orbs=cover?'':'<div class="orb orb-one"></div><div class="orb orb-two"></div><div class="orbit"></div>';
 let identity='';if(brand.name||brand.logo){const inner=(brand.logo?`<img class="tour-brand-logo" src="${escapeHtml(brand.logo)}" alt="${escapeHtml(brand.name?brand.name+' logo':'Tour logo')}">`:'')+(brand.name?`<span>${escapeHtml(brand.name)}</span>`:'');identity=`<div class="tour-identity">${brand.website?`<a href="${escapeHtml(brand.website)}" target="_blank" rel="noopener noreferrer">${inner}</a>`:`<div>${inner}</div>`}</div>`;}
 const footer=(brand.footer||brand.showStudioCredit)?`<footer class="tour-footer">${brand.footer?`<p>${linkedHtml(brand.footer)}</p>`:''}${brand.showStudioCredit?`<a class="studio-credit" href="${studioCreditUrl}" target="_blank" rel="noopener noreferrer">made with 3DGS Perspectives Studio</a>`:''}</footer>`:'';
 const noscript=text(title)||tourBranding(project).title;
 return `<!--tour-welcome-start--><div id="tour-welcome" class="viewer" style="${glassVars(project?.appearance)}"><section class="title-screen"><div class="title-art title-backdrop" role="img" aria-label="Tour cover"${art}>${orbs}</div><div class="title-copy">${identity}<h1>${escapeHtml(title)}</h1><p class="lead">${linkedHtml(description)}</p>${footer}</div><div class="title-side"></div></section></div><noscript id="tour-noscript">${escapeHtml(noscript)}</noscript><!--tour-welcome-end-->`;
}
async function readTourBranding(root){try{return tourBranding(JSON.parse(await fs.readFile(path.join(root,'config','tour.json'),'utf8')));}catch{return tourBranding();}}
function imageType(ref){const extension=path.extname(new URL(ref,'https://tour.local/').pathname).toLowerCase();return {'.ico':'image/x-icon','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.avif':'image/avif'}[extension]||'';}
function brandedHead(project){const b=tourBranding(project),tags=[`<title>${escapeHtml(b.title)}</title>`],meta=(name,value,property=false)=>{if(value)tags.push(`<meta ${property?'property':'name'}="${name}" content="${escapeHtml(value)}">`);};
 meta('description',b.description);meta('theme-color',b.themeColor);meta('og:type','website',true);meta('og:title',b.title,true);meta('og:site_name',b.name,true);meta('og:description',b.description,true);
 if(b.favicon)tags.push(`<link rel="icon"${imageType(b.favicon)?` type="${imageType(b.favicon)}"`:''} href="${escapeHtml(b.favicon)}">`);
 if(b.publicUrl){tags.push(`<link rel="canonical" href="${escapeHtml(b.publicUrl)}">`);meta('og:url',b.publicUrl,true);}
 const image=b.socialImage&&(b.publicUrl?new URL(b.socialImage,b.publicUrl).href:b.socialImage);meta('og:image',image,true);meta('twitter:card',image?'summary_large_image':'summary');meta('twitter:title',b.title);meta('twitter:description',b.description);meta('twitter:image',image);
 tags.push(`<style id="tour-welcome-css">${welcomeCss}</style>`);
 return tags.join('\n');
}
function brandIndexHtml(html,project,{startPicture}={}){const head=brandedHead(project),welcome=welcomeMarkup(project,startPicture);
 if(!/<head\b/i.test(html))html=`<!doctype html><html><head></head><body>${html}</body></html>`;
 html=html.replace(/(<head\b[^>]*>)([\s\S]*?)(<\/head\s*>)/i,(_all,open,content,close)=>{
  const cleaned=content.replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi,'').replace(/<style\b[^>]*\bid=["']tour-welcome-css["'][^>]*>[\s\S]*?<\/style\s*>/gi,'').replace(/<meta\b[^>]*>/gi,tag=>/\b(?:name|property)\s*=\s*["'](?:description|theme-color|generator|og:[^"']*|twitter:[^"']*)["']/i.test(tag)?'':tag).replace(/<link\b[^>]*>/gi,tag=>/\brel\s*=\s*["'](?:canonical|(?:shortcut\s+)?icon|apple-touch-icon(?:-precomposed)?)["']/i.test(tag)?'':tag);
  return open+cleaned+'\n'+head+'\n'+close;
 });
 if(!/<body\b/i.test(html))html=html.replace(/<\/head\s*>/i,'</head><body></body>');
 return html.replace(/<!--tour-welcome-start-->[\s\S]*?<!--tour-welcome-end-->\s*/g,'').replace(/<body\b[^>]*>/i,open=>open+welcome);
}
function launcherHead(b){return `<title>${escapeHtml(b.title)} · Local tour</title>${b.favicon?`<link rel="icon" href="${escapeHtml(b.favicon)}">`:''}`;}
function launcherIdentity(b){return `${b.logo?`<img alt="" src="${escapeHtml(b.logo)}" style="max-width:180px;max-height:80px;object-fit:contain">`:''}<small>${b.website?`<a href="${escapeHtml(b.website)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.name)}</a>`:escapeHtml(b.name)}</small><h1>${escapeHtml(b.title)}</h1>`;}
function launcherFooter(b){return `${b.footer?`<p class="note">${escapeHtml(b.footer)}</p>`:''}${b.showStudioCredit?`<p class="note"><a href="${studioCreditUrl}" target="_blank" rel="noopener noreferrer">made with 3DGS Perspectives Studio</a></p>`:''}`;}
module.exports={escapeHtml,tourBranding,readTourBranding,brandIndexHtml,launcherHead,launcherIdentity,launcherFooter,studioCreditUrl};