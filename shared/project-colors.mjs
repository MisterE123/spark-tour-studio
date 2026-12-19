import {recentColorLimit} from './appearance.mjs';

function unique(colors){
 return [...new Set(colors.filter(Boolean).map(color=>color.toLowerCase()))];
}

/** Record the committed choice in the same undo step as the edit. */
export function rememberColor(project,color){
 if(color)project.recentColors=unique([color,...project.recentColors||[]]).slice(0,recentColorLimit);
}

/** Also offer existing colors in projects that predate the palette. */
export function projectColors(project){
 const recent=unique(project.recentColors||[]);
 const used=[project.appearance?.glassTint,project.appearance?.bubblePulse?.color,project.branding?.themeColor];
 const style=value=>used.push(value?.tint,value?.pulse?.color);
 style(project.bubbles);
 for(const scene of project.scenes||[]){
  style(scene.bubbles);
  for(const hotspot of scene.hotspots||[])style(hotspot);
  const bg=scene.background;
  if(bg?.type==='solid')used.push(bg.topColor??bg.color,bg.bottomColor??bg.color);
 }
 return {recent,others:unique(used).filter(color=>!recent.includes(color))};
}
