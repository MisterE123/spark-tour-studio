// The test pictures of the stereo card checks (issue #21, plan T13): drawn here, written as PNG files, so that a
// tour under test fetches them as it would a published `media/` file. One side-by-side pair whose halves cannot be
// mistaken for each other, and the points that tell them apart, in one eye's picture (u across, v down, 0 to 1).
//
// Left half: red, a white block "L" and a white square. Right half: blue, a white block "R" and the same square
// `DISPARITY` pixels further right (behind the card). The letters are at the same place in both halves.
import fs from 'node:fs/promises';
import {PNG} from 'pngjs';

export const PAIR={width:1280,height:360};
/** Right-eye position of the square minus the left eye's, in pixels of one eye's 640-pixel picture. */
export const DISPARITY=24;
const EYE=640;
/** The square: 120 px, centred in the left eye's picture, `DISPARITY` further right in the right eye's. */
export const SQUARE={size:120,x:EYE/2,y:180};
// The letters, as rectangles [x0, y0, x1, y1] in one eye's 640 × 360 picture.
const BAR=[48,40,108,320];
const L=[BAR,[48,260,220,320]];
const R=[BAR,[48,40,220,100],[160,40,220,190],[48,140,220,190],[120,190,170,250],[160,250,220,320]];

/** Points in one eye's picture (u, v): what each says about which half an eye was given. */
export const POINTS={
 // white in the L only: the foot, left of the R's leg
 lOnly:[134/EYE,290/360],
 // white in the R only: the top bar of the R
 rOnly:[134/EYE,70/360],
 // white in both: the shared upright
 upright:[78/EYE,210/360],
 // the background colour, away from letters and square, across the picture
 field:[[.5,.9],[.8,.25],[.8,.75],[.95,.5],[.42,.08]],
};

function draw(width,height,paint){
 const png=new PNG({width,height});
 const rect=([x0,y0,x1,y1],[r,g,b])=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*width+x)*4;png.data[i]=r;png.data[i+1]=g;png.data[i+2]=b;png.data[i+3]=255;}};
 paint(rect);
 return PNG.sync.write(png);
}

/** The side-by-side pair, 1280 × 360. */
export function pairPng(){
 return draw(PAIR.width,PAIR.height,rect=>{
  const white=[255,255,255],half=SQUARE.size/2;
  rect([0,0,EYE,360],[255,0,0]);rect([EYE,0,2*EYE,360],[0,0,255]);
  for(const r of L)rect(r,white);
  for(const [x0,y0,x1,y1] of R)rect([x0+EYE,y0,x1+EYE,y1],white);
  rect([SQUARE.x-half,SQUARE.y-half,SQUARE.x+half,SQUARE.y+half],white);
  rect([EYE+SQUARE.x+DISPARITY-half,SQUARE.y-half,EYE+SQUARE.x+DISPARITY+half,SQUARE.y+half],white);
 });
}
/** A mono thumbnail (16:9), green on the left and yellow on the right, so that a mirrored or halved picture shows. */
export function monoPng(){return draw(640,360,rect=>{rect([0,0,320,360],[0,192,0]);rect([320,0,640,360],[224,224,0]);});}
/** A 16:9 picture named as a stereo preview: not side by side, so it must be refused. */
export function widePng(){return draw(640,360,rect=>rect([0,0,640,360],[255,0,255]));}

export async function writePictures(folder,names={pair:'pair.png',mono:'mono.png',wide:'wide.png'}){
 await fs.mkdir(folder,{recursive:true});
 const {default:path}=await import('node:path');
 await fs.writeFile(path.join(folder,names.pair),pairPng());
 await fs.writeFile(path.join(folder,names.mono),monoPng());
 await fs.writeFile(path.join(folder,names.wide),widePng());
}

export const isRed=([r,g,b])=>r>170&&g<80&&b<80;
export const isBlue=([r,g,b])=>b>170&&r<80&&g<80;
export const isWhite=([r,g,b])=>r>170&&g>170&&b>170;
