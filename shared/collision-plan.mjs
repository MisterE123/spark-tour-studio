// The plan is X/Z in world metres and uniformly scaled regardless of panel width.
export const PLAN_WIDTH=306, PLAN_HEIGHT=124;
const MARGIN=10, FOOTER=22, DRAW_HEIGHT=PLAN_HEIGHT-MARGIN-FOOTER;
export function fitCollisionPlan(shapes){
 let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
 for(const {points} of shapes)for(const {x,z} of points){
  minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
 }
 if(!Number.isFinite(minX))return null;
 const w=maxX-minX,h=maxZ-minZ,extent=Math.max(w,h);
 const scale=Math.min((PLAN_WIDTH-2*MARGIN)/Math.max(w,.001),DRAW_HEIGHT/Math.max(h,.001),extent>=5?8:Infinity);
 // Fit a round scale in the footer. A height-limited footprint needs a
 // shorter bar than a wide footprint. Keep a common 10 m reference on
 // room-sized plans; smaller footprints can still use a sub-metre scale.
 const target=Math.min(PLAN_WIDTH/5,DRAW_HEIGHT/3)/scale;
 const decade=10**Math.floor(Math.log10(target));
 const candidates=[.5,1,2,5,10].map(n=>n*decade);
 const nearest=candidates.reduce((a,b)=>Math.abs(Math.log(a/target))<=Math.abs(Math.log(b/target))?a:b);
 const metres=extent>=5?Math.max(10,nearest):nearest;
 const originX=minX+w/2,originZ=minZ+h/2;
 const project=({x,z})=>({x:PLAN_WIDTH/2+(x-originX)*scale,y:MARGIN+DRAW_HEIGHT/2+(z-originZ)*scale});
 return {project,scale,metres};
}
export function footprintArea(points){
 if(points.length<3)return 0;
 const first=points[0];let sum=0;
 for(let i=1;i+1<points.length;i++){
  const a=points[i],b=points[i+1];sum+=(a.x-first.x)*(b.z-first.z)-(a.z-first.z)*(b.x-first.x);
 }
 return Math.abs(sum)/2;
}
function contains(points,x,z){
 let inside=false;
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const a=points[j],b=points[i],dx=b.x-a.x,dz=b.z-a.z;
  if(Math.abs(dx*(z-a.z)-dz*(x-a.x))<=1e-8*Math.hypot(dx,dz)&&
     x>=Math.min(a.x,b.x)-1e-8&&x<=Math.max(a.x,b.x)+1e-8&&
     z>=Math.min(a.z,b.z)-1e-8&&z<=Math.max(a.z,b.z)+1e-8)return true;
  if((a.z>z)!==(b.z>z)&&x<(dx*(z-a.z))/dz+a.x)inside=!inside;
 }
 return inside;
}
export function pickCollisionPlanShape(shapes,x,z){
 let best='',area=Infinity;
 for(const shape of shapes)if(shape.area>0&&shape.area<area&&contains(shape.points,x,z)){
  best=shape.id;area=shape.area;
 }
 return best;
}
