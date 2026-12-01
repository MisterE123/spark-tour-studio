import {readFile} from 'node:fs/promises';
import {findRecentMotionReturns} from './quest-pre-motion.mjs';

const [file,start='-Infinity',end='Infinity']=process.argv.slice(2);
if(!file||Number.isNaN(Number(start))||Number.isNaN(Number(end))||Number(start)>Number(end)){
 throw Error('Usage: node scripts/quest-recent-return-check.mjs burst.json [start-ms] [end-ms]');
}

const capture=JSON.parse(await readFile(file,'utf8'));
const burst=capture.imageBurst??capture;
const startMs=Number(start),endMs=Number(end);
const inWindow=row=>row.timeMs>=startMs&&row.timeMs<=endMs;
const sampled=burst.rows.filter(row=>row.status==='sampled'&&inWindow(row));
const result=findRecentMotionReturns(burst,{startMs,endMs});
console.log(JSON.stringify({
 file,
 stage:burst.stage,
 samplesPerEye:burst.columns*burst.rowsPerEye,
 sampled:sampled.length,
 timeRangeMs:[sampled[0]?.timeMs,sampled.at(-1)?.timeMs],
 distinctFingerprints:[0,1].map(eye=>new Set(sampled.map(row=>row.hashes?.[eye]).filter(Boolean)).size),
 ...result,
},null,2));
