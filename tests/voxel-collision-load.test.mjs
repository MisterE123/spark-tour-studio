// Finding, fetching and checking a scene's voxel collision, and telling when it is stale.
import test from 'node:test';
import assert from 'node:assert/strict';
import {voxelCollisionUrls,sceneTransformMatches,loadVoxelCollision} from '../shared/voxel-collision-load.mjs';
import {voxelStudioBlock} from '../shared/voxel-generation.mjs';
import {voxelScene} from './voxel-fixture.mjs';

const transform=(position=[0,0,0],rotation=[0,0,0],scale=1)=>({position,rotation,scale});

test('both files of the pair resolve like any collider reference, the hosted base included',()=>{
 const base='https://tour.example/app/index.html',scene={collider:'colliders/abc/scene.voxel.json'};
 assert.deepEqual(voxelCollisionUrls(scene,{},base),{json:'https://tour.example/app/colliders/abc/scene.voxel.json',bin:'https://tour.example/app/colliders/abc/scene.voxel.bin'});
 assert.deepEqual(voxelCollisionUrls(scene,{collisionBaseUrl:'https://cdn.example/tour/'},base),{json:'https://cdn.example/tour/colliders/abc/scene.voxel.json',bin:'https://cdn.example/tour/colliders/abc/scene.voxel.bin'});
 // an exported hosted collider is named after its asset, and a query survives
 assert.equal(voxelCollisionUrls({collider:'assets/asset.voxel.json?v=3'},{},base).bin,'https://tour.example/app/assets/asset.voxel.bin?v=3');
 assert.equal(voxelCollisionUrls({collider:'https://other.example/x/room.voxel.json'},{collisionBaseUrl:'https://cdn.example/'},base).bin,'https://other.example/x/room.voxel.bin');
 for(const collider of ['colliders/a.collision.glb','colliders/a/scene.collision.json','',undefined])assert.throws(()=>voxelCollisionUrls({collider},{},base),/voxel\.json/);
});

test('collision is stale when the scene has moved, turned or scaled since, and not for noise',()=>{
 const made=transform([1,2,3],[.1,.5,-.2],2);
 assert.equal(sceneTransformMatches(made,structuredClone(made)),true);
 assert.equal(sceneTransformMatches(made,JSON.parse(JSON.stringify(made))),true,'through a save');
 assert.equal(sceneTransformMatches(made,transform([1+5e-5,2,3-5e-5],[.1+5e-6,.5,-.2],2+1e-6)),true,'noise far below a voxel');
 assert.equal(sceneTransformMatches(made,transform([1.001,2,3],[.1,.5,-.2],2)),false,'moved a millimetre');
 assert.equal(sceneTransformMatches(made,transform([1,2,3],[.1,.5001,-.2],2)),false,'turned');
 assert.equal(sceneTransformMatches(made,transform([1,2,3],[.1,.5,-.2],2.001)),false,'scaled');
 assert.equal(sceneTransformMatches(made,transform([1,2,3],[.1,.5+2*Math.PI,-.2],2)),true,'a whole turn is the same rotation');
 assert.equal(sceneTransformMatches(transform(),transform([0,0,0],[0,0,0],1)),true);
 for(const broken of [undefined,null,{},transform([0,0],[0,0,0],1),transform([0,0,0],[0,NaN,0],1),transform([0,0,0],[0,0,0],'1')]){assert.equal(sceneTransformMatches(broken,transform()),false);assert.equal(sceneTransformMatches(transform(),broken),false);}
});

function pair(studio){
 const {metadata,buffer}=voxelScene({size:[2,2,2]}).box(0,0,0,2,.2,2).octree();
 if(studio)metadata.studio=studio;
 return {json:new TextEncoder().encode(JSON.stringify(metadata)),bin:new Uint8Array(buffer)};
}
const serve=files=>async(url,{signal}={})=>{
 if(signal?.aborted)throw new DOMException('Aborted','AbortError');
 const body=files[url];
 return body===undefined?new Response('missing',{status:404}):new Response(body,{headers:{'content-length':String(body.byteLength)}});
};
const urls={json:'https://t/scene.voxel.json',bin:'https://t/scene.voxel.bin'};

test('a collision pair loads into a collider, with the transform it was generated in',async()=>{
 const made=transform([4,0,-2],[0,1,0],3),studio=voxelStudioBlock({transform:made,scope:'selected',volumes:[],options:{detail:'auto'},seed:[0,1,0],capsule:{height:1.7,radius:.2}});
 const files=pair(studio),fractions=[];
 const loaded=await loadVoxelCollision(urls,{fetch:serve({[urls.json]:files.json,[urls.bin]:files.bin}),progress:fraction=>fractions.push(fraction)});
 assert.equal(loaded.collision.numVoxelsX,40);assert.equal(loaded.collision.isVoxelSolid(3,1,3),true);assert.equal(loaded.collision.isVoxelSolid(3,8,3),false);
 assert.deepEqual(loaded.sourceTransform,made);assert.equal(fractions.at(-1),1,'progress ends at the whole file');
 assert.deepEqual(loaded.studio,studio,'the Studio record comes back');assert.deepEqual(loaded.bytes,{json:files.json.byteLength,bin:files.bin.byteLength},'and the size of each file');assert.ok(loaded.metadata.voxelResolution>0);
 // a pair without the Studio's record (written by other tools) loads, with no transform to compare
 const plain=pair(),other=await loadVoxelCollision(urls,{fetch:serve({[urls.json]:plain.json,[urls.bin]:plain.bin})});
 assert.equal(other.sourceTransform,undefined);assert.ok(other.collision);
 assert.equal(other.studio,undefined);assert.equal(other.bytes.bin,plain.bin.byteLength);
});

test('a missing, truncated or mismatched pair is refused with a reason',async()=>{
 const files=pair(),load=served=>loadVoxelCollision(urls,{fetch:serve(served)});
 await assert.rejects(load({}),/Collision request failed \(404\)/);
 await assert.rejects(load({[urls.json]:files.json}),/Collision data request failed \(404\)/);
 await assert.rejects(load({[urls.json]:new TextEncoder().encode('{nope'),[urls.bin]:files.bin}),/not valid JSON/);
 await assert.rejects(load({[urls.json]:new TextEncoder().encode('{}'),[urls.bin]:files.bin}),/no voxel data/);
 await assert.rejects(load({[urls.json]:files.json,[urls.bin]:files.bin.slice(0,-4)}),/does not match its metadata/);
 const longer=new Uint8Array(files.bin.byteLength+4);longer.set(files.bin);
 await assert.rejects(load({[urls.json]:files.json,[urls.bin]:longer}),/larger than expected/);
 const damaged=files.bin.slice();new Uint32Array(damaged.buffer)[0]=0x0100ffff;
 await assert.rejects(load({[urls.json]:files.json,[urls.bin]:damaged}),/damaged/);
 const old=JSON.parse(new TextDecoder().decode(files.json));old.version='1.0';
 await assert.rejects(load({[urls.json]:new TextEncoder().encode(JSON.stringify(old)),[urls.bin]:files.bin}),/version/i);
 const controller=new AbortController();controller.abort();
 await assert.rejects(loadVoxelCollision(urls,{signal:controller.signal,fetch:serve({[urls.json]:files.json,[urls.bin]:files.bin})}),{name:'AbortError'});
});
