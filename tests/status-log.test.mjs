import test from 'node:test';
import assert from 'node:assert/strict';
import {createStatusLog} from '../shared/status-log.mjs';

test('date-stamped status history merges consecutive duplicates only and unsubscribes',()=>{
 let time=0,seen=0;
 const log=createStatusLog(30,()=>time+=1000),off=log.subscribe(()=>seen++);
 log.append('Waiting');log.append('Waiting');log.append('');
 log.append('Started');log.append('Waiting');off();log.append('Done');
 assert.equal(seen,4);
 assert.equal(log.version(),5);
 assert.deepEqual(log.read().split('\n'),[
  '[1970-01-01T00:00:01.000Z] Waiting (×2)',
  '[1970-01-01T00:00:03.000Z] Started',
  '[1970-01-01T00:00:04.000Z] Waiting',
  '[1970-01-01T00:00:05.000Z] Done',
 ]);
});

test('progress keeps first and final samples, and distinguishes phases, totals and resets',()=>{
 const log=createStatusLog(30,()=>0);
 for(const message of ['Compress · 1 / 400','Compress · 1 / 400','Compress · 20 / 400','Compress · 400 / 400','Compress · 400 / 400',
  'Compress · 10 / 400','Compress · 90 / 400','Compress · 1 / 200','Compress · 200 / 200','Write · 2 / 200','Done'])log.append(message);
 const text=log.read().replaceAll('[1970-01-01T00:00:00.000Z] ','');
 assert.deepEqual(text.split('\n'),['Compress · 1 / 400 (×2)','Compress · 400 / 400 (×2)','Compress · 10 / 400','Compress · 90 / 400','Compress · 1 / 200','Compress · 200 / 200','Write · 2 / 200','Done']);
});

test('sessions are isolated and the cap retains newest groups with truncation notice',()=>{
 const a=createStatusLog(2,()=>0),b=createStatusLog(2,()=>0);
 for(const m of ['one','two','Chunk · 2 / 400','Chunk · 400 / 400'])a.append(m);
 b.append('other job');
 assert.match(a.read(),/^\[1 earlier log entry omitted\]/);
 assert.doesNotMatch(a.read(),/ one/);
 assert.match(a.read(),/ two/);
 assert.match(a.read(),/Chunk · 400 \/ 400/);
 assert.doesNotMatch(a.read(),/other job/);
 assert.match(b.read(),/other job/);
});

test('the truncation notice counts with its noun',()=>{
 const log=createStatusLog(1,()=>0);
 log.append('one');log.append('two');
 assert.match(log.read(),/^\[1 earlier log entry omitted\]/);
 log.append('three');
 assert.match(log.read(),/^\[2 earlier log entries omitted\]/);
});
