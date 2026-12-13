import { simulate } from '../core/fv.js';

self.onmessage = (e) => {
  const { id, scene, dx } = e.data;
  try {
    const r = simulate(scene, { dx, frameEveryS: 600, tEndH: 72 });
    const buffers = r.frames.map((f) => f.T.buffer);
    self.postMessage({
      id, ok: true, nx: r.nx, ny: r.ny, dx: r.dx, mat: r.mat, owner: r.owner,
      frames: r.frames, series: r.series, stats: r.stats, simHours: r.simHours, runtimeMs: r.runtimeMs, dt: r.dt,
    }, buffers);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err) });
  }
};
