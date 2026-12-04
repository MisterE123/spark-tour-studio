import test from 'node:test';
import assert from 'node:assert/strict';
import {homeModel,pageOf,creditLine,wrapLines,describe,maxScroll,clampScroll,scrollThumb,headerBottom,DESCRIPTION_MAX_LINES,DESCRIPTION_LINE,DESCRIPTION_TOP,CARD,HERO,HOME_WIDTH,PAGE_SIZE} from '../shared/xr-home.mjs';

const scenes=n=>Array.from({length:n},(_,i)=>({id:'s'+i,name:'Scene '+(i+1)}));
const overlap=(a,b)=>a.x<b.x+b.w-1e-6&&b.x<a.x+a.w-1e-6&&a.y<b.y+b.h-1e-6&&b.y<a.y+a.h-1e-6;
const rows=model=>[...new Set(model.cards.map(c=>c.y))].length;

test('one scene is one hero card, no heading, no pager, a panel 1.02 m high',()=>{
 const m=homeModel({scenes:scenes(1)});
 assert.equal(m.layout,'single');assert.equal(m.cards.length,1);assert.equal(m.heading,false);assert.equal(m.pager,false);
 assert.equal(m.cards[0].w,HERO.width);assert.ok(Math.abs(m.cards[0].x-(HOME_WIDTH-HERO.width)/2)<1e-6,'centred');
 assert.ok(Math.abs(m.height-(headerBottom(0)+.02+HERO.imageHeight+HERO.strip+.05+.10+.06))<.011,'height '+m.height);
});
test('two and three scenes: one row, centred, 0.33 m shorter than two rows',()=>{
 const full=homeModel({scenes:scenes(6)}).height;
 for(const n of [2,3]){
  const m=homeModel({scenes:scenes(n)});
  assert.equal(m.layout,'row');assert.equal(m.cards.length,n);assert.equal(rows(m),1);assert.equal(m.pager,false);assert.equal(m.heading,true);
  assert.ok(Math.abs(full-m.height-(CARD.height+CARD.rowGap))<1e-3);
  const left=m.cards[0].x,right=HOME_WIDTH-(m.cards[n-1].x+m.cards[n-1].w);assert.ok(Math.abs(left-right)<1e-3,'centred');
 }
});
test('four to six scenes: two rows, the last row centred, 1.22 m for two full rows',()=>{
 for(const n of [4,6]){
  const m=homeModel({scenes:scenes(n)});
  assert.equal(m.layout,'grid');assert.equal(m.cards.length,n);assert.equal(rows(m),2);assert.equal(m.pager,false);
  assert.ok(Math.abs(m.height-(headerBottom(0)+.09+2*CARD.height+CARD.rowGap+.05+.10+.06))<.011,'height '+m.height);
  const last=m.cards.filter(c=>c.y===m.cards.at(-1).y);
  const left=last[0].x,right=HOME_WIDTH-(last.at(-1).x+last.at(-1).w);assert.ok(Math.abs(left-right)<1e-3,'last row centred');
 }
});
test('seven scenes: pages of six, a pager, "1 / 2", and the second page has one card',()=>{
 const m=homeModel({scenes:scenes(7)});
 assert.equal(m.cards.length,PAGE_SIZE);assert.equal(m.pager,true);assert.equal(m.pageCount,2);assert.equal(m.pagerText,'1 / 2');assert.equal(m.canPrevious,false);assert.equal(m.canNext,true);
 const second=homeModel({scenes:scenes(7),page:1});
 assert.equal(second.cards.length,1);assert.equal(second.cards[0].sceneId,'s6');assert.equal(second.cards[0].number,7);assert.equal(second.pagerText,'2 / 2');assert.equal(second.canNext,false);
});
test('24 and 40 scenes: 4 and 7 pages, every scene on exactly one page, the page is clamped',()=>{
 for(const [n,pages] of [[24,4],[40,7]]){
  const seen=[];
  for(let p=0;p<pages;p++){const m=homeModel({scenes:scenes(n),page:p});assert.equal(m.pageCount,pages);assert.equal(m.pagerText,`${p+1} / ${pages}`);seen.push(...m.cards.map(c=>c.sceneId));}
  assert.deepEqual(seen,scenes(n).map(s=>s.id));
  assert.equal(homeModel({scenes:scenes(n),page:99}).page,pages-1);assert.equal(homeModel({scenes:scenes(n),page:-3}).page,0);
  assert.equal(homeModel({scenes:scenes(n)}).headingText.right,n+' scenes');
 }
});
test('cards are 0.385 m wide, fit inside the panel, do not overlap, and lie above the footer',()=>{
 for(const n of [2,3,4,6,7,24,40]){
  const m=homeModel({scenes:scenes(n)});
  for(const c of m.cards){assert.ok(Math.abs(c.w-.385)<.001,'width');assert.ok(c.x>=.06-1e-6&&c.x+c.w<=HOME_WIDTH-.06+1e-6,'inside');assert.ok(c.y+c.h<=m.footerTop+1e-6,'above the footer');}
  for(let i=0;i<m.cards.length;i++)for(let j=i+1;j<m.cards.length;j++)assert.equal(overlap(m.cards[i],m.cards[j]),false,`${n}: ${i} and ${j}`);
 }
});
test('tags: Start here until a scene was visited, You were here replaces it',()=>{
 const base={scenes:scenes(3),startSceneId:'s1'};
 assert.deepEqual(homeModel(base).cards.map(c=>c.tag),['','Start here','']);
 assert.deepEqual(homeModel({...base,visited:true}).cards.map(c=>c.tag),['','','']);
 assert.deepEqual(homeModel({...base,visited:true,leftSceneId:'s2'}).cards.map(c=>[c.tag,c.here]),[['',false],['',false],['You were here',true]]);
 assert.deepEqual(homeModel({...base,leftSceneId:'s1'}).cards.map(c=>c.tag),['','You were here','']);
});
test('names: kept in the tour order, blank ones numbered',()=>{
 const m=homeModel({scenes:[{id:'a',name:'  Tidal \n Causeway '},{id:'b',name:''},{id:'c'}]});
 assert.deepEqual(m.cards.map(c=>c.name),['Tidal Causeway','Scene 2','Scene 3']);
});
test('pageOf: the page with the scene left, else the start, else the first',()=>{
 const ids=scenes(40).map(s=>s.id);
 assert.equal(pageOf(ids,'s13','s0'),2);assert.equal(pageOf(ids,undefined,'s39'),6);assert.equal(pageOf(ids,'nope','alsono'),0);assert.equal(pageOf([]),0);
});
test('no scenes: no cards, no crash',()=>{const m=homeModel({scenes:[]});assert.equal(m.cards.length,0);assert.equal(m.pager,false);assert.equal(homeModel().cards.length,0);});
test('credit line: first non-empty footer line, studio credit unless turned off',()=>{
 assert.deepEqual(creditLine({footer:'\n  Photos by A\nsecond',showStudioCredit:true}),{footer:'Photos by A',studio:true});
 assert.deepEqual(creditLine({footer:'',showStudioCredit:false}),{footer:'',studio:false});assert.deepEqual(creditLine(undefined),{footer:'',studio:false});
});
// The description block (issue #29): a measure of ten units per character stands in for the canvas.
const measure=text=>text.length*10;
const LONG='The Saltmarsh Light stands at the end of a mile-long causeway that floods twice a day. Keepers lived here from 1843 until the lamp was automated in 1971. This tour walks from the tidal causeway through the keeper\u2019s cottage and the boat shed, then climbs the 112 steps to the lamp room. Allow about twenty minutes. Wear boots if you visit in person: the causeway is wet even at low tide, and the wind on the gallery is strong.';
const words=text=>text.split(/\s+/).filter(Boolean);
test('wrapLines: every word kept, in order, each line fits, no ellipsis anywhere',()=>{
 const lines=wrapLines(LONG,measure,400);
 assert.ok(lines.length>3);assert.ok(lines.every(line=>measure(line)<=400));
 assert.deepEqual(words(lines.join(' ')),words(LONG));assert.ok(!lines.join('').includes('\u2026'));
});
test('wrapLines: empty text has no lines; new lines are spaces; a word wider than a line is broken, not lost',()=>{
 assert.deepEqual(wrapLines('',measure,500),[]);assert.deepEqual(wrapLines('  \n ',measure,500),[]);assert.deepEqual(wrapLines(undefined,measure,500),[]);
 assert.deepEqual(wrapLines('one\ntwo\n\nthree',measure,500),['one two three']);
 const out=wrapLines('x'.repeat(60),measure,200);assert.ok(out.length>=3&&out.every(line=>measure(line)<=200));assert.equal(out.join(''),'x'.repeat(60));
});
test('describe: a description that fits the panel is shown whole, no scroll, at the full width',()=>{
 const text='The Saltmarsh Light, an old lighthouse. Allow twenty minutes.';
 const out=describe(text,measure,1000,700);
 assert.equal(out.scrolls,false);assert.equal(out.width,1000);assert.deepEqual(words(out.lines.join(' ')),words(text));assert.ok(out.lines.length<=DESCRIPTION_MAX_LINES);
 assert.deepEqual(describe('',measure,1000,700),{lines:[],scrolls:false,width:1000});
});
test('describe: a long description scrolls: all of it, narrower, never cut',()=>{
 const text=(LONG+' ').repeat(3);
 const out=describe(text,measure,400,300);
 assert.equal(out.scrolls,true);assert.equal(out.width,300);assert.ok(out.lines.length>DESCRIPTION_MAX_LINES);
 assert.deepEqual(words(out.lines.join(' ')),words(text));assert.ok(!out.lines.join('').includes('\u2026'));assert.ok(out.lines.every(line=>measure(line)<=300));
});
test('the scroll range and thumb: clamped, proportional, and a short text has none',()=>{
 assert.equal(maxScroll(30),30-DESCRIPTION_MAX_LINES);assert.equal(maxScroll(3),0);
 assert.equal(clampScroll(-4,30),0);assert.equal(clampScroll(99,30),maxScroll(30));assert.equal(clampScroll(NaN,30),0);assert.equal(clampScroll(5,30),5);
 assert.deepEqual(scrollThumb(0,DESCRIPTION_MAX_LINES),{start:0,size:1});
 const top=scrollThumb(0,30),end=scrollThumb(99,30),mid=scrollThumb(maxScroll(30)/2,30);
 assert.equal(top.start,0);assert.ok(Math.abs(top.size-DESCRIPTION_MAX_LINES/30)<1e-3);assert.ok(Math.abs(end.start+end.size-1)<1e-3,'the thumb reaches the end of the track');
 assert.ok(mid.start>0&&mid.start<end.start);assert.ok(scrollThumb(0,5000).size>=.12,'never thinner than a tenth of the track');
});test('the header grows with the description, up to the most lines, and the panel with it',()=>{
 let before=0;
 for(let lines=0;lines<=DESCRIPTION_MAX_LINES;lines++){const header=headerBottom(lines);assert.ok(header>before,'grows at '+lines);before=header;}
 assert.ok(headerBottom(3)>=DESCRIPTION_TOP+3*DESCRIPTION_LINE);
 const base=homeModel({scenes:scenes(6)}),tall=homeModel({scenes:scenes(6),descriptionLines:DESCRIPTION_MAX_LINES}),capped=homeModel({scenes:scenes(6),descriptionLines:50});
 assert.ok(Math.abs(tall.height-base.height-(headerBottom(DESCRIPTION_MAX_LINES)-headerBottom(0)))<1e-3);assert.equal(capped.height,tall.height,'capped at the most lines');
 assert.equal(tall.headerBottom,headerBottom(DESCRIPTION_MAX_LINES));
 for(const c of tall.cards)assert.ok(c.y>=tall.headerBottom+.07,'cards stay under the heading row');
});