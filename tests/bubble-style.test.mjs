import test from 'node:test';
import assert from 'node:assert/strict';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {glassVariables,resolveBubbleStyle,pulseColor,pulseOpacity,defaultPulse,recentColorLimit} from '../shared/appearance.mjs';
import {projectColors,rememberColor} from '../shared/project-colors.mjs';

function fixture(){
 const p=blankProject(),scene=newScene('room','Room','m.sog');
 p.startScene=scene.id;p.scenes.push(scene);
 const bubble={id:'return',kind:'scene',position:[0,1,0],target:'room',label:''};
 scene.hotspots.push(bubble);return {p,scene,bubble};
}

test('neutral tours stay neutral, and tour glass is the first source for bubble appearance',()=>{
 const {p,scene,bubble}=fixture();
 assert.deepEqual(resolveBubbleStyle(p,scene,bubble),{tint:undefined,pulse:undefined});
 const saved=ProjectSchema.parse(p);
 assert.ok(!saved.bubbles&&!saved.appearance&&!saved.recentColors);
 assert.deepEqual(saved.scenes[0].hotspots[0],bubble);
 p.appearance={glassTint:'#ff8000',glassShade:.5,bubblePulse:defaultPulse};
 assert.equal(glassVariables(p.appearance)['--glass-strong'],'rgba(107,54,0,0.5)');
 assert.deepEqual(resolveBubbleStyle(p,scene,bubble),{tint:'#ff8000',pulse:defaultPulse});
});

test('tint and glow inherit independently, and explicit off survives a round trip',()=>{
 const {p,scene,bubble}=fixture(),style=()=>resolveBubbleStyle(p,scene,bubble);
 p.appearance={glassTint:'#916cff',bubblePulse:defaultPulse};
 p.bubbles={tint:'#55c0ed',pulse:null};
 assert.deepEqual(style(),p.bubbles);
 scene.bubbles={pulse:{color:'#ffeedd',period:4,strength:.5}};
 assert.deepEqual(style(),{tint:p.bubbles.tint,pulse:scene.bubbles.pulse});
 scene.bubbles.tint='#c75e24';
 bubble.pulse=null;
 assert.deepEqual(style(),{tint:'#c75e24',pulse:null});
 bubble.tint='#000000';
 const saved=ProjectSchema.parse(JSON.parse(JSON.stringify(p))),room=saved.scenes[0];
 assert.deepEqual(resolveBubbleStyle(saved,room,room.hotspots[0]),{tint:'#000000',pulse:null});
 delete bubble.tint;delete bubble.pulse;
 assert.deepEqual(style(),scene.bubbles);
 delete scene.bubbles;
 assert.deepEqual(style(),p.bubbles);
 delete p.bubbles;
 assert.deepEqual(style(),{tint:'#916cff',pulse:defaultPulse});
});

test('project colors remember unique committed choices and include previous settings',()=>{
 const {p,scene,bubble}=fixture();
 p.branding={themeColor:'#ABCDEF'};p.appearance={glassTint:'#112233'};p.bubbles={tint:'#ABCDEF'};
 scene.background={type:'solid',color:'#abcdef',bottomColor:'#444444'};
 scene.bubbles={pulse:{...defaultPulse,color:'#123456'}};bubble.tint='#ca11ab';
 for(const color of ['#abcdef','#aabbcc','#AbCdEf'])rememberColor(p,color);
 assert.deepEqual(projectColors(p),{recent:['#abcdef','#aabbcc'],others:['#112233','#123456','#ca11ab','#444444']});
 for(let n=0;n<=recentColorLimit;n++)rememberColor(p,'#'+n.toString(16).padStart(6,'0'));
 const saved=ProjectSchema.parse(JSON.parse(JSON.stringify(p)));
 assert.equal(saved.recentColors.length,recentColorLimit);
 assert.ok(!saved.recentColors.includes('#000000'));
 assert.ok(projectColors(saved).others.includes('#abcdef'));
 assert.deepEqual(projectColors(fixture().p),{recent:[],others:[]});
});

test('project schema rejects unsafe colors and invalid glow parameters',()=>{
 for(const invalid of ['#abc','no','rgba(0,0,0,.1)','#12345678','red;url(test)']){
  const {p,scene,bubble}=fixture();
  for(const patch of [{appearance:{glassTint:invalid}},{bubbles:{tint:invalid}},{recentColors:[invalid]}])
   assert.equal(ProjectSchema.safeParse({...p,...patch}).success,false);
  bubble.tint=invalid;assert.equal(ProjectSchema.safeParse(p).success,false);delete bubble.tint;
  scene.bubbles={pulse:{...defaultPulse,color:invalid}};
  assert.equal(ProjectSchema.safeParse(p).success,false);
 }
 for(const patch of [{strength:NaN},{strength:1.5},{strength:0},{period:0},{period:Infinity},{period:8}]){
  const {p,bubble}=fixture();bubble.pulse={...defaultPulse,...patch};
  assert.equal(ProjectSchema.safeParse(p).success,false);
 }
});

test('auto glow follows tint, and reduced motion holds a steady halo',()=>{
 assert.equal(pulseColor(undefined,defaultPulse),'#ffffff');
 assert.equal(pulseColor('#000000',defaultPulse),'#ffffff');
 assert.equal(pulseColor('#008080',defaultPulse),'#00ffff');
 assert.equal(pulseColor('#008080',{...defaultPulse,color:'#aa3344'}),'#aa3344');
 assert.equal(pulseOpacity(defaultPulse,0),pulseOpacity(defaultPulse,2400));
 assert.ok(pulseOpacity(defaultPulse,0)<pulseOpacity(defaultPulse,1200));
 assert.equal(pulseOpacity(defaultPulse,1200),defaultPulse.strength);
 assert.equal(pulseOpacity(defaultPulse,1200,true),pulseOpacity(defaultPulse,0,true));
});
