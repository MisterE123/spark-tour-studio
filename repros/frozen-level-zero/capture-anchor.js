(() => {
  const r = tourRuntime,
    x = r.renderer.xr,
    s = r.mesh.stream,
    t = s.tree,
    cam = x.getCamera(),
    c = new s.stereoCoverage.constructor();
  if (
    !x.isPresenting ||
    x.getSession()?.visibilityState !== "visible" ||
    cam.cameras.length !== 2 ||
    !r.ready
  )
    throw Error("Native stereo unready");
  c.update(cam.cameras, s.matrixWorld);
  const ranges = [];
  for (let i = 0; i < t.leaves; i++)
    if (c.visibleInAnyEye(t.bounds, i * 6)) {
      let at = i * t.levels;
      if (t.file[at] < 0) throw Error("Missing level zero");
      ranges.push({
        leaf: i,
        file: new URL(t.files[t.file[at]]).pathname
          .split("/")
          .slice(-2)
          .join("/"),
        offset: t.offset[at],
        count: t.count[at],
      });
    }
  return {
    scene: r.active.name,
    id: r.active.id,
    src: r.active.source,
    asset: s.matrixWorld.elements,
    head: r.backend.head.matrixWorld.elements,
    eyes: cam.cameras.map((e) => ({
      world: e.matrixWorld.elements,
      proj: e.projectionMatrix.elements,
      viewport: e.viewport.toArray(),
    })),
    params: r.backend.settings,
    ranges,
    environment: t.environment,
    rate: x.getSession().frameRate,
  };
})();
