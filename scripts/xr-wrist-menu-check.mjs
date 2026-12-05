import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {blankProject, newScene} from '../shared/project.mjs';
import {floorVoxels} from './voxel-runtime-harness.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';
import {stationaryDetailLabel,xrComfortShieldLabel} from '../shared/visitor-preferences.mjs';

const project = blankProject();
// A small, solid magenta JPEG, deliberately unlike the neutral icon fallback.
const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCAAnVJ/9k=';
const gallery = newScene('gallery', 'Gallery', 'scan/lod-meta.json');
// A voxel floor to walk on: the description is served at once, the voxels when the check lets them go.
const floor = floorVoxels().octree();
gallery.collider = 'floor.voxel.json';
gallery.modes.push('explore');
gallery.viewpoints.push(
  ...Array.from({length: 7}, (_, index) => ({
    ...gallery.viewpoints[0],
    id: 'view-' + (index + 2),
    name: 'View ' + (index + 2),
    position: [(index + 1) / 4, 1.7, 3],
  })),
  {...gallery.viewpoints[0], id: 'private', name: 'Private entry', listed: false},
);
gallery.viewpoints[0].thumbnail = 'data:image/jpeg;base64,' + jpeg;
const courtyard = newScene('courtyard', 'Courtyard', gallery.source);
courtyard.modes = ['fly'];
courtyard.thumbnailMode = 'custom';
courtyard.thumbnail = 'custom.jpg';
project.scenes = [gallery, courtyard];
project.startScene = gallery.id;
project.pages = [{
  id: 'story',
  title: 'Gallery story',
  html: '',
  blocks: [{type: 'text', text: Array.from({length: 35}, (_, index) => 'Story paragraph ' + index).join('\n'),url:''}],
}];
gallery.hotspots = [{id: 'story', label: 'Gallery story', kind: 'page', target: 'story', position: [0, 1.7, 1]}];

const assets = new Map(Object.entries(sogLodFixture().files).map(([name, bytes]) => ['/scan/' + name, bytes]));
const cacheDir = await mkdtemp(path.join(tmpdir(), 'spark-wrist-menu-'));
let releaseFloor;
const server = await createServer({
  configFile: false,
  cacheDir,
  optimizeDeps: {entries: ['src/runtime.ts', 'src/viewer.tsx']},
  server: {host: '127.0.0.1', port: 0, watch: null},
  plugins: [{
    name: 'wrist-menu-fixture',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = new URL(req.url, 'http://localhost').pathname;
        if (name === '/wrist-menu') {
          res.setHeader('Content-Type', 'text/html');
          res.end('<!doctype html><main style="position:fixed;inset:0"></main>');
        } else if (name === '/config/tour.json') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(project));
        } else if (name === '/config/hosting.json') {
          res.setHeader('Content-Type', 'application/json');
          res.end('{}');
        } else if (name === '/floor.voxel.json') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(floor.metadata));
        } else if (name === '/floor.voxel.bin') {
          releaseFloor = () => {
            if (!res.writableEnded) res.end(Buffer.from(floor.buffer));
          };
        } else if (name === '/custom.jpg') {
          res.setHeader('Content-Type', 'image/jpeg');
          res.end(Buffer.from(jpeg, 'base64'));
        } else if (assets.has(name)) {
          res.end(assets.get(name));
        } else {
          next();
        }
      });
    },
  }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    channel: process.env.SPARK_TEST_BROWSER_CHANNEL || 'msedge',
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const context = await browser.newContext({viewport: {width: 1000, height: 750}});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/wrist-menu?radixBackend=webgpu-gl`);
  await page.evaluate(async project => {
    const {TourRuntime} = await import('/src/runtime.ts');
    const runtime = await TourRuntime.create(document.querySelector('main'));
    await runtime.load(project, {assetBaseUrl: './', sceneUrls: {}}, location.href);
    window.wrist = {runtime};
  }, project);
  await page.waitForFunction(() => wrist.runtime.ready);

  // Emulate poses at the controller boundary. The ray, target selection,
  // trigger lifecycle, menus, reader and navigation are the production code.
  await page.evaluate(() => {
    const {runtime: r} = wrist;
    const manager = r.renderer.xr;
    const session = new EventTarget();
    session.inputSources = [];
    session.visibilityState = 'visible';
    session.end = async () => { throw Error('Unexpected XR session end'); };
    manager.getSession = () => session;
    manager.updateCamera = () => {};
    manager.getCamera = () => r.camera;
    manager.isPresenting = true;
    manager.dispatchEvent({type: 'sessionstart'});
    r.onWristHome = () => { throw Error('Unexpected Home navigation'); };
    r.renderer.setAnimationLoop(null);
    r.renderer.render = () => {};
    r.renderer.clearDepth = () => {};
    r.backend.hasPresented = () => true;
    r.camera.position.set(0, 1.6, 0);
    r.jump('start', false);
    r.xrFly = false;

    const [left, right] = r.controllers;
    for (const [index, hand] of [left, right].entries()) {
      hand.userData.handedness = index ? 'right' : 'left';
      hand.matrixAutoUpdate = true;
      hand.visible = true;
      hand.position.set(index ? .3 : -.32, 1.27, -.43);
    }
    wrist.tick = () => r.frame(Math.max(r.last + 16, performance.now()));
    wrist.buttons = root => root.visible ? root.children.filter(child => child.visible && child.userData.label) : [];
    wrist.dockButtons = () => wrist.buttons(r.wristDock);
    wrist.menuButtons = () => wrist.buttons(r.hud);
    wrist.button = label => [...wrist.menuButtons(), ...wrist.dockButtons()].find(child => child.userData.label === label);
    wrist.hasThumbnailPixels = mesh => {
      const canvas = mesh?.material.map?.image;
      if (!canvas) return false;
      const {data} = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let matches = 0;
      for (let i = 0; i < data.length; i += 32) {
        if (data[i] > 220 && data[i + 1] < 45 && data[i + 2] > 165 && data[i + 3] === 255) matches++;
      }
      return matches > 250;
    };
    wrist.projectedPanelsAreSeparate = (first, second) => {
      const corners = mesh => {
        const {width, height} = mesh.geometry.parameters;
        return [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([x, y]) =>
          mesh.localToWorld(r.rig.position.clone().set(x * width, y * height, 0)).project(r.camera));
      };
      const outlines = [corners(first), corners(second)];
      // Rotated panels can share part of a bounding box without overlapping.
      return outlines.some(outline => outline.some((corner, index) => {
        const next = outline[(index + 1) % outline.length];
        const project = point => (next.y - corner.y) * point.x - (next.x - corner.x) * point.y;
        const [a, b] = outlines.map(points => points.map(project));
        return Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a);
      }));
    };
    wrist.aimAt = (point, hand = right) => {
      r.scene.updateMatrixWorld(true);
      r.overlay.updateMatrixWorld(true);
      hand.lookAt(point);
      hand.rotateY(Math.PI);
      hand.updateWorldMatrix(true, false);
      wrist.tick();
      r.controllerRay(hand);
      return r.hitUI(hand);
    };
    wrist.point = (object, hand) => {
      if (!object?.visible) throw Error('Missing visible XR target');
      const hit = wrist.aimAt(object.getWorldPosition(r.rig.position.clone()), hand);
      if (hit !== object) throw Error(`XR ray hit ${hit?.userData.label ?? 'no action'} instead of ${object.userData.label ?? object.userData.badgeTitle}`);
    };
    wrist.click = (label, hand = right) => {
      const target = label === 'wrist opener' ? wrist.dockButtons().find(child => child.userData.label === 'Tour menu') : wrist.button(label);
      if (!target?.userData.action) throw Error('Missing enabled XR action: ' + label);
      wrist.point(target, hand);
      hand.dispatchEvent({type: 'selectstart'});
      hand.dispatchEvent({type: 'selectend'});
      wrist.tick();
    };
    wrist.grip = (hand = left) => {
      hand.dispatchEvent({type: 'squeezestart'});
      wrist.tick();
    };
    Object.assign(wrist, {left, right, session});
    wrist.tick();
  });
  const click = label => page.evaluate(label => wrist.click(label), label);
  const state = () => page.evaluate(() => {
    const {runtime: r, session} = wrist;
    return {
      mode: r.mode, view: r.currentViewpoint, open: r.menuOpen, mount: r.hudMount,
      dock: wrist.dockButtons().filter(child => child.userData.action).map(child => child.userData.label),
      menu: wrist.menuButtons().filter(child => child.userData.action).map(child => child.userData.label),
      dockPosition: r.wristDock.position.toArray(),
      reader: r.currentPage?.id, offset: r.xrContent.offset, shade: r.readingShade.visible,
      sameSession: r.renderer.xr.getSession() === session,
    };
  });
  const includes = (actual, ...expected) => {
    for (const label of expected) assert.ok(actual.includes(label), `Missing "${label}" in ${actual.join(', ')}`);
  };

  let menu = await state();
  assert.equal(menu.open, false);
  includes(menu.dock, 'Tour menu', 'Viewpoints', 'Walk', 'Free fly', 'Starting view', 'View 2', 'Next viewpoints');
  assert.ok(!menu.dock.includes('View 3'));
  const dockPosition = menu.dockPosition;
  await page.waitForFunction(() => wrist.hasThumbnailPixels(wrist.runtime.wristDock.getObjectByName('Wrist control artwork')));
  assert.ok(await page.evaluate(() => {
    const r = wrist.runtime, dock = r.wristDock;
    const savedViews = dock.getObjectByName('Saved views');
    const navigation = dock.getObjectByName('Navigation style selector');
    if (!savedViews || !navigation) return false;
    const aboveGap = savedViews.position.y - savedViews.geometry.parameters.height / 2;
    const belowGap = navigation.position.y + navigation.geometry.parameters.height / 2;
    const gap = dock.localToWorld(r.rig.position.clone().set(0, (aboveGap + belowGap) / 2, 0));
    return aboveGap - belowGap > .03 && wrist.projectedPanelsAreSeparate(savedViews, navigation) &&
      wrist.aimAt(gap)?.parent !== dock;
  }), 'Saved viewpoints and movement styles occupy separate panels with a visible gap');
  await click('wrist opener');
  menu = await state();
  assert.equal(menu.mount, 'hand');
  assert.deepEqual(menu.dockPosition, dockPosition, 'Opening Scenes retains the left-wrist anchor');
  includes(menu.menu, 'Gallery', 'Courtyard', 'Scenes', 'Settings', 'Tour help', 'Home', 'Exit VR');
  includes(menu.dock, 'Viewpoints', 'Walk', 'Free fly', 'Starting view');
  assert.ok(!menu.dock.includes('Close menu'), 'Closing belongs to the expanded menu');
  await page.waitForFunction(() => ['Gallery', 'Courtyard'].every(label => wrist.hasThumbnailPixels(wrist.button(label))));
  await click('wrist opener');
  assert.equal((await state()).open, false, 'The same hamburger closes the open menu');
  await page.evaluate(() => wrist.grip());
  assert.equal((await state()).open, true, 'Grip still opens the menu');
  await click('wrist opener');
  assert.equal((await state()).open, false, 'The hamburger can close a menu opened by grip');
  const menuButton = (pressed, count = 13, handedness = 'left', trackedHand = false) => page.evaluate(
    ({pressed, count, handedness, trackedHand}) => {
      const {session} = wrist;
      let source = session.inputSources[0];
      if (!source || source.gamepad.buttons.length !== count || source.handedness !== handedness || !!source.hand !== trackedHand) {
        source = {handedness, hand: trackedHand ? new Map() : undefined, targetRayMode: 'tracked-pointer',
          gamepad: {buttons: Array.from({length: count}, () => ({pressed: false})), axes: []}};
        session.inputSources = [source];
      }
      if (count > 12) source.gamepad.buttons[12].pressed = pressed;
      wrist.tick();
    }, {pressed, count, handedness, trackedHand},
  );
  await menuButton(true, 12);
  assert.equal((await state()).open, false, 'A shorter gamepad has no physical Menu action');
  await menuButton(true, 13, 'right');
  assert.equal((await state()).open, false, 'Right controller is ignored');
  await menuButton(true, 13, 'left', true);
  assert.equal((await state()).open, false, 'Tracked hands do not use the gamepad binding');
  await menuButton(true);
  assert.equal((await state()).open, true, 'Physical left Menu button opens the menu');
  await menuButton(true);
  assert.equal((await state()).open, true, 'Holding the button does not repeat');
  await menuButton(false);
  await menuButton(true);
  assert.equal((await state()).open, false, 'A second press closes the menu');
  await menuButton(false);
  await page.evaluate(() => wrist.grip());
  await menuButton(true);
  assert.equal((await state()).open, false, 'Physical Menu closes a menu opened by grip');
  await menuButton(false);
  await click('wrist opener');
  await menuButton(true);
  assert.equal((await state()).open, false, 'Physical Menu closes a menu opened by the hamburger');
  await menuButton(false);
  await menuButton(true);
  await click('wrist opener');
  assert.equal((await state()).open, false, 'Hamburger closes a menu opened by the physical Menu button');
  await page.evaluate(() => { wrist.session.inputSources = []; wrist.tick(); });
  await click('wrist opener');
  await click('Close menu');
  await click('Next viewpoints');
  menu = await state();
  includes(menu.dock, 'View 3', 'View 4');
  assert.ok(!menu.dock.includes('Starting view'));
  await click('Next viewpoints');
  includes((await state()).dock, 'View 5', 'View 6');
  await click('Next viewpoints');
  menu = await state();
  includes(menu.dock, 'View 7', 'View 8');
  assert.ok(!menu.dock.includes('Private entry'));
  await click('Previous viewpoints');
  await click('View 5');
  assert.equal((await state()).view, 'view-5');
  assert.equal((await state()).open, false);

  await click('Walk');
  await page.waitForFunction(() => wrist.runtime.preparingMode);
  menu = await state();
  assert.equal(menu.mode, 'jumps', 'Walk waits for real collision data');
  assert.ok(!menu.dock.includes('Walk'), 'Pending Walk cannot be submitted twice');
  await page.waitForFunction(() => wrist.runtime.collisionState === 'loading');
  for (let i = 0; !releaseFloor && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(releaseFloor, 'Walk requested the real fixture collider');
  releaseFloor();
  await page.evaluate(() => wrist.runtime.modeTransition);
  assert.equal((await state()).mode, 'explore');
  includes((await state()).dock, 'Starting view');
  await click('Starting view');
  assert.equal((await state()).mode, 'jumps', 'A saved view can be selected directly from Walk');
  assert.equal((await state()).view, 'start');
  await click('Free fly');
  assert.equal((await state()).mode, 'fly');
  includes((await state()).dock, 'Starting view', 'View 2');
  await click('View 2');
  assert.equal((await state()).mode, 'jumps', 'A saved view can be selected directly from Free fly');
  assert.equal((await state()).view, 'view-2');
  await click('Free fly');
  await click('Viewpoints');
  assert.equal((await state()).mode, 'jumps');
  assert.ok((await state()).dock.some(label => /^Starting view|^View \d+$/.test(label)));

  await page.evaluate(() => wrist.grip());
  await click('Settings');
  await click('Movement');
  includes((await state()).menu, 'Turning', 'Increase Movement speed',xrComfortShieldLabel);
  assert.equal(await page.evaluate(()=>wrist.runtime.xrComfortShield),true);
  await click(xrComfortShieldLabel);
  assert.equal(await page.evaluate(()=>wrist.runtime.xrComfortShield),false);
  const previousSpeed = await page.evaluate(() => wrist.runtime.speedMultiplier);
  await click('Increase Movement speed');
  assert.ok(await page.evaluate(previous => wrist.runtime.speedMultiplier > previous, previousSpeed));
  await click('Back');
  await click('Display & audio');
  includes((await state()).menu,'Automatic detail',stationaryDetailLabel);
  assert.deepEqual(await page.evaluate(()=>[wrist.runtime.stationaryDetail,!!wrist.runtime.performanceSettings.adaptiveDetail]),[true,false]);
  await click(stationaryDetailLabel);
  assert.deepEqual(await page.evaluate(()=>[wrist.runtime.stationaryDetail,!!wrist.runtime.performanceSettings.adaptiveDetail]),[false,false]);

  const desktop=await context.newPage();
  await desktop.addInitScript(()=>{
   const xr=new EventTarget();xr.isSessionSupported=async()=>true;
   Object.defineProperty(navigator,'xr',{value:xr,configurable:true});
  });
  try{
   await desktop.goto(`${origin}/?radixBackend=webgpu-gl&diagnostics=1`);
   await desktop.getByRole('button',{name:'Settings',exact:true}).click();
   await desktop.getByText('VR controls',{exact:true}).click();
   const comfort=desktop.getByLabel(xrComfortShieldLabel,{exact:true});
   const stationary=desktop.getByLabel(stationaryDetailLabel,{exact:true});
   await expect(comfort).not.toBeChecked();
   await expect(stationary).not.toBeChecked();
   await desktop.waitForFunction(()=>!!window.tourRuntime);
   assert.deepEqual(await desktop.evaluate(()=>[window.tourRuntime.xrComfortShield,window.tourRuntime.stationaryDetail]),[false,false]);
   await comfort.check();await stationary.check();
   assert.deepEqual(await desktop.evaluate(()=>[window.tourRuntime.xrComfortShield,window.tourRuntime.stationaryDetail,!!window.tourRuntime.performanceSettings.adaptiveDetail]),[true,true,false]);
   await desktop.evaluate(async()=>{
    const {setVisitorViewSetting}=await import('/src/wrist-settings.ts');
    setVisitorViewSetting(window.tourRuntime,'xrComfortShield',false);
    setVisitorViewSetting(window.tourRuntime,'stationaryDetail',false);
   });
   await expect(comfort).not.toBeChecked();
   await expect(stationary).not.toBeChecked();
  }finally{await desktop.close();}

  await click('Close menu');
  await page.evaluate(() => {
    wrist.left.visible = false;
    wrist.tick();
  });
  await click('wrist opener');
  menu = await state();
  assert.equal(menu.mount, 'fallback');
  includes(menu.menu, 'Gallery', 'Settings', 'Tour help');
  includes(menu.dock, 'Viewpoints', 'Walk', 'Free fly');
  await click('Tour help');
  await click('wrist opener');
  assert.equal((await state()).open, false, 'The hamburger closes a submenu too');
  await click('wrist opener');
  includes((await state()).menu, 'Gallery', 'Courtyard');
  await click('Close menu');
  await page.evaluate(() => {
    wrist.right.visible = false;
    wrist.tick();
  });
  assert.deepEqual((await state()).dock, [], 'An untracked dock cannot intercept a ray');
  await page.evaluate(() => {
    wrist.left.visible = true;
    wrist.tick();
    wrist.click('wrist opener', wrist.left);
  });
  assert.equal((await state()).mount, 'fallback');
  await page.evaluate(() => {
    wrist.left.userData.inputSource = {hand: new Map()};
    wrist.click('Close menu', wrist.left);
    delete wrist.left.userData.inputSource;
  });
  assert.equal((await state()).open, false);

  await page.evaluate(async () => {
    const r = wrist.runtime;
    wrist.right.visible = true;
    await r.visit({sceneId: 'gallery', kind: 'bubble', id: 'story'});
    wrist.tick();
    r.xrContent.scroll(.6);
    wrist.tick();
  });
  const reader = await state();
  assert.equal(reader.reader, 'story');
  assert.ok(reader.shade && reader.offset > 0);
  assert.ok(await page.evaluate(() => {
    const r = wrist.runtime;
    const card = r.hud.children.find(child => child.userData.contentCard);
    return r.wristDock.children.filter(child => child.userData.blocks)
      .every(panel => wrist.projectedPanelsAreSeparate(panel, card));
  }), 'The reader leaves the shortcut dock visible below it');
  await click('wrist opener');
  menu = await state();
  assert.equal(menu.shade, false);
  includes(menu.menu, 'Back to content', 'Gallery');
  await click('Back to content');
  assert.equal((await state()).reader, 'story');
  assert.equal((await state()).offset, reader.offset);
  assert.equal((await state()).shade, true);
  await click('Tour menu');
  await click('Exit VR');
  includes((await state()).menu, 'Stay in VR');
  await click('Stay in VR');
  includes((await state()).menu, 'Back to content', 'Courtyard');
  await click('Courtyard');
  // This wait has timed out twice in CI and never on a developer machine. Give a slow shared runner room, and if it
  // still does not arrive, say what the runtime was doing rather than only "Timeout".
  try {
    await page.waitForFunction(() => {
      wrist.tick();
      return wrist.runtime.ready && wrist.runtime.active?.id === 'courtyard';
    }, undefined, {timeout: 120000});
  } catch (error) {
    const seen = await page.evaluate(() => {
      const r = wrist.runtime;
      return {ready: r.ready, active: r.active?.id, presenting: r.renderer?.xr?.isPresenting, menuOpen: r.menuOpen,
        shown: r.mesh?.stats?.shown, loading: r.loading ?? null, status: r.status ?? r.lastStatus ?? null,
        home: r.xrHome?.group?.visible ?? null, menu: (typeof wrist.state === 'function' ? wrist.state()?.menu : null)};
    }).catch(problem => ({unreadable: String(problem)}));
    console.error('Wrist scene change did not arrive. Runtime: ' + JSON.stringify(seen) + ' · page errors: ' + JSON.stringify(errors));
    throw error;
  }
  await page.evaluate(() => {
    if (!wrist.runtime.menuOpen) wrist.grip();
  });
  menu = await state();
  assert.equal(menu.mode, 'fly');
  includes(menu.dock, 'Free fly');
  assert.ok(!menu.dock.some(label => ['Walk', 'Viewpoints', 'Starting view'].includes(label)));
  assert.equal(await page.evaluate(() => !!wrist.runtime.wristDock.getObjectByName('Saved views')), false);
  assert.ok(!menu.menu.includes('Back to content'));
  assert.equal(menu.sameSession, true);
  assert.deepEqual(errors, []);
  console.log('PASS separate wrist controls and photo pagination, embedded/custom photo pixels, tracked-hand fallbacks, actual Walk transition, reader context and XR session continuity.');
} finally {
  releaseFloor?.();
  await browser?.close();
  await server.close();
  await rm(cacheDir, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
}
