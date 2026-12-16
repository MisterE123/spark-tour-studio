// Scene coordinates stay local. Only world lengths and the reference are in meters.
export const factors = {m:1, cm:.01, mm:.001, ft:.3048, in:.0254, 'ft-in':.3048};
export function distanceMeters(a,b,scale) {
  return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])*scale;
}
export function calibration(scale, measured, target) {
  if (![scale,measured,target].every(n=>Number.isFinite(n)&&n>0) || measured<1e-8) return null;
  const next = scale*(target/measured);
  return Number.isFinite(next)&&next>=.0001&&Number.isFinite(Math.fround(next))?next:null;
}
function decimal(n,places) {
  const rounded=Number(n.toFixed(places));
  return String(rounded || Number(n.toPrecision(5)));
}
export function formatLength(meters,unit) {
  if(unit==='ft-in'){
    const inches=Number((meters/factors.in).toFixed(3));
    return Math.floor(inches/12)+'′ '+decimal(inches%12,3)+'″';
  }
  return decimal(meters/factors[unit],unit==='mm'?1:unit==='cm'?2:4)+' '+unit;
}
export function parseLength(input,unit) {
  const text=input.trim().toLowerCase().replace(/[′’]/g,"'").replace(/[″”]/g,'"').replace(/(\d),(\d)/g,'$1.$2');
  const pair=text.match(/^(\d+)\s*(?:ft|feet|foot|')\s*(\d*\.?\d+)\s*(?:in|inches|inch|")?$/);
  const single=text.match(/^((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(mm|cm|m|ft|in|'|")?$/);
  let value;
  if(pair && +pair[2]<12)value=+pair[1]*factors.ft + +pair[2]*factors.in;
  else if(single){
    const u=single[2]||unit;
    value=Number(single[1])*factors[u==="'"?'ft':u==='"'?'in':u];
  }
  return Number.isFinite(value)&&value>0?value:null;
}
