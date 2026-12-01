// Standalone so the same function can run in a remote debugging target.
// Install during a diagnostic tour session and uninstall after collecting.
export function installQuestPoseProbe(runtime = globalThis.tourRuntime, capacity = 240, keepOpening = false) {
  const node = runtime?.backend?.node;
  if (typeof runtime?.frame !== 'function' || typeof node?.onBeforeRender !== 'function') {
    throw new Error('TourRuntime with the Radix draw callback is required');
  }
  const frame = runtime.frame;
  const draw = node.onBeforeRender;
  const limit = Number.isFinite(capacity) ? Math.max(1, Math.min(2000, Math.floor(capacity))) : 240;
  const history = new Array(limit);
  const opening = [];
  let size = 0, next = 0, current, views, lastTime;
  const rig = runtime.rig;
  const expected = rig.matrixWorld.clone(), actual = expected.clone();
  const a = rig.position.clone(), b = a.clone(), scale = a.clone();
  const qa = rig.quaternion.clone(), qb = qa.clone();
  const snapshot = (position,orientation) => ({position:position.toArray(),quaternion:orientation.clone().normalize().toArray()});
  function matrixPose(matrix){
    matrix.decompose(a,qa,scale);
    return snapshot(a,qa);
  }

  function sampledDraw(renderer, scene, camera, ...rest) {
    if (current && views && current.poseStatus === 'no-splat-draw') {
      try {
        if (!camera?.isArrayCamera || camera.cameras.length !== views.length) {
          current.poseStatus = 'eye-count-mismatch';
        } else {
          current.drawRigPose=matrixPose(rig.matrixWorld);
          current.eyes = views.map((view, index) => {
            expected.fromArray(view.transform.matrix).premultiply(rig.matrixWorld);
            expected.decompose(a, qa, scale);
            if(index === 0) current.worldPose = {position:a.toArray(),quaternion:qa.toArray()};
            actual.copy(camera.cameras[index].matrixWorldInverse).invert().decompose(b, qb, scale);
            // Locomotion/scene scale applies to physical translation; report
            // the residual in tracking-space meters rather than tour units.
            const units = Math.hypot(...rig.matrixWorld.elements.slice(0, 3));
            const viewport=camera.cameras[index].viewport;
            return {eye: view.eye, viewport:viewport?[viewport.z,viewport.w]:undefined,viewportOrigin:viewport?[viewport.x,viewport.y]:undefined,drawnPose:snapshot(b,qb),angleErrorDeg: qa.normalize().angleTo(qb.normalize()) * 180 / Math.PI,
              positionErrorM: units > 0 ? a.distanceTo(b) / units : null};
          });
          current.poseStatus = 'sampled';
        }
      } catch { current.poseStatus = 'draw-sample-unavailable'; }
    }
    return draw.call(this, renderer, scene, camera, ...rest);
  }
  function sampledFrame(timeMs, xrFrame) {
    if (!xrFrame) return frame.apply(this, arguments);
    const start = performance.now();
    current = {timeMs, intervalMs: lastTime === undefined ? null : timeMs - lastTime,
      poseStatus: 'no-reference-space', eyes: []};
    lastTime = timeMs;
    try {
      const space = runtime.renderer.xr.getReferenceSpace();
      if (space) {
        const pose=xrFrame.getViewerPose(space);
        views = pose?.views;
        if(pose?.transform?.matrix)current.trackingPose=matrixPose(expected.fromArray(pose.transform.matrix));
        current.startRigPose=snapshot(rig.position,rig.quaternion);
        current.mode=runtime.mode;
        current.poseStatus = views?.length ? 'no-splat-draw' : 'no-tracked-pose';
      }
    } catch { current.poseStatus = 'tracked-pose-unavailable'; }
    try { return frame.apply(this, arguments); }
    finally {
      current.durationMs = performance.now() - start;
      history[next] = current;
      if (keepOpening && opening.length < limit) opening.push(current);
      next = (next + 1) % limit;
      size = Math.min(size + 1, limit);
      current = views = undefined;
    }
  }
  node.onBeforeRender = sampledDraw;
  runtime.frame = sampledFrame;
  return {
    latest() {return size ? history[(next-1+limit)%limit] : undefined;},
    opening() {return opening.slice();},
    snapshot() {
      return {capacity: limit, frames: Array.from({length:size}, (_,i) => history[(next-size+i+limit)%limit])};
    },
    uninstall() {
      if (runtime.frame === sampledFrame) runtime.frame = frame;
      if (node.onBeforeRender === sampledDraw) node.onBeforeRender = draw;
    }
  };
}
