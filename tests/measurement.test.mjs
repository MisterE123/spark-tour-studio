import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calibration,distanceMeters,formatLength,parseLength} from '../shared/measurement.mjs';

test('a roof measured in a calibrated scene transfers at full precision',()=>{
 const a=[8,-3,5],b=[8,0,9];
 const known=distanceMeters(a,b,2.4),current=distanceMeters(a,b,1.6);
 assert.equal(known,12);assert.equal(current,8);
 const next=calibration(1.6,current,known);
 assert.ok(Math.abs(next-2.4)<1e-12);
 assert.ok(Math.abs(distanceMeters(a,b,next)-known)<1e-12);
 assert.equal(calibration(1,8,12),1.5);
});
test('rejects invalid and effectively coincident lengths',()=>{
 for(const n of [0,-1,Infinity,NaN,null,undefined]){
  assert.equal(calibration(1,n,12),null);assert.equal(calibration(1,12,n),null);
 }
 assert.equal(calibration(1,1e-10,1),null);
 assert.equal(calibration(1,100000,1),null);
 for(const v of ['','0','-2 m','3ft 12in','1..3','4 px','Infinity','1e400'])assert.equal(parseLength(v,'m'),null);
});
test('copy and paste lengths across unit systems',()=>{
 for(const [text,value] of [['1,5 m',1.5],[' 150cm ',1.5],['1500 mm',1.5],['10 ft',3.048],['12′ 6″',3.81],['12\' 6"',3.81],['12 ft 6 in',3.81],['150in',3.81]]){
  assert.ok(Math.abs(parseLength(text,'mm')-value)<1e-12,text);
 }
 for(const unit of ['m','cm','mm','ft','in','ft-in']){
  const text=formatLength(3.814126,unit);
  assert.ok(Math.abs(parseLength(text,'m')-3.814126)<.00006,text);
 }
 assert.equal(formatLength(.304799999,'ft-in'),'1′ 0″');
 assert.equal(parseLength('10','ft-in'),3.048);
});
