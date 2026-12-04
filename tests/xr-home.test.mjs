import test from 'node:test';
import assert from 'node:assert/strict';
import {homeModel,pageOf,creditLine,CARD,HERO,HOME_WIDTH,PAGE_SIZE} from '../shared/xr-home.mjs';

const scenes=n=>Array.from({length:n},(_,i)=>({id:'s'+i,name:'Scene '+(i+1)}));
const overlap=(a,b)=>a.x<b.x+b.w-1e-6&&b.x<a.x+a.w-1e-6&&a.y<b.y+b.h-1e-6&&b.y<a.y+a.h-1e-6;
const rows=model=>[...new Set(model.cards.map(c=>c.y))].length;

test('one scene is one hero card, no heading, no pager, a panel 1.02 m high',()=>{
 const m=homeModel({scenes:scenes(1)});
 assert.equal(m.layout,'single');assert.equal(m.cards.length,1);assert.equal(m.heading,false);assert.equal(m.pager,false);
 assert.equal(m.cards[0].w,HERO.width);assert.ok(Math.abs(m.cards[0].x-(HOME_WIDTH-HERO.width)/2)<1e-6,'centred');
 assert.ok(Math.abs(m.height-1.02)<.011,'height '+m.height);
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
  assert.ok(Math.abs(m.height-1.22)<.011,'height '+m.height);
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