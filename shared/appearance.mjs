import {z} from 'zod';

export const ColorSchema=z.string().regex(/^#[0-9a-f]{6}$/i);
export const recentColorLimit=12;
export const PulseSchema=z.object({
 color:ColorSchema.optional(),
 strength:z.number().finite().min(.1).max(1),
 period:z.number().finite().min(1).max(6)
});
export const defaultPulse={strength:.8,period:2.4};
export const AppearanceSchema=z.object({
 glassShade:z.number().finite().min(0).max(1).default(.26),
 glassTint:ColorSchema.optional(),
 bubblePulse:PulseSchema.optional()
});
// Absent settings follow the parent. Explicitly disabling a pulse must survive a save.
export const BubbleStyleSchema=z.object({tint:ColorSchema.optional(),pulse:PulseSchema.nullable().optional()});

export function glassBubbleStyle(project){
 return {tint:project?.appearance?.glassTint,pulse:project?.appearance?.bubblePulse};
}
export function resolveBubbleStyle(project,scene,hotspot){
 const glass=glassBubbleStyle(project),tour=project?.bubbles,local=scene?.bubbles;
 const pulse=[hotspot,local,tour,glass].find(style=>style?.pulse!==undefined)?.pulse;
 return {tint:hotspot?.tint??local?.tint??tour?.tint??glass.tint,pulse};
}
export function colorChannels(hex='#000000'){
 const n=typeof hex==='string'?parseInt(hex.slice(1),16):0;
 return [n>>16&255,n>>8&255,n&255];
}
// Automatic halos follow the effective tint, with a light rim on dark or neutral glass.
export function pulseColor(tint,pulse){
 if(pulse?.color)return pulse.color;
 if(!tint)return '#ffffff';
 const rgb=colorChannels(tint),peak=Math.max(...rgb);
 if(peak<40)return '#ffffff';
 return '#'+rgb.map(c=>Math.round(c*255/peak).toString(16).padStart(2,'0')).join('');
}
export function pulseOpacity(pulse,timeMs,reducedMotion=false){
 const wave=reducedMotion ? .75 : .5-.5*Math.cos(2*Math.PI*timeMs/(1000*pulse.period));
 return pulse.strength*(.18+.82*wave);
}

/** Keep white text legible even with a bright tint. Untinted glass stays neutral. */
export function glassVariables(appearance){
 const shade=Number.isFinite(appearance?.glassShade)?Math.min(1,Math.max(0,appearance.glassShade)):.26;
 const rgb=colorChannels(appearance?.glassTint).map(channel=>Math.round(channel*.42)).join(',');
 const alpha=value=>Math.round(value*1000)/1000;
 return {'--glass':`rgba(${rgb},${alpha(shade*.46)})`,'--glass-strong':`rgba(${rgb},${alpha(shade)})`,'--panel':`rgba(${rgb},${alpha(shade*.92)})`};
}
