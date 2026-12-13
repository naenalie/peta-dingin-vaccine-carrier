// Progressive Walk on Stars image of the air between packs and vials.
import { makeDomain, nearestBody, walk, estimate, mulberry32, frameSampler } from '../core/wos.js';

let job = 0;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'stop') { job++; return; }
  const dom = makeDomain(m.scene);
  const g = frameSampler(dom, m.frame, m.nx, m.ny, m.dx);
  if (m.type === 'probe') {
    const t0 = performance.now();
    const est = estimate(dom, m.x, m.y, g, mulberry32(m.seed || 1), m.walks || 4000);
    self.postMessage({ type: 'probe', x: m.x, y: m.y, T: est.T, se: est.se, ms: performance.now() - t0, walks: m.walks || 4000 });
    return;
  }
  // type 'image'
  const my = ++job;
  const res = m.res;
  const px = (m.scene.W) / res;
  const sum = new Float64Array(res * res);
  const air = new Uint8Array(res * res);
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const x = (i + 0.5) * px, y = (j + 0.5) * px;
    air[j * res + i] = nearestBody(dom, x, y).d > 0 ? 1 : 0;
  }
  const rng = mulberry32(m.seed || 3);
  let pass = 0;
  const t0 = performance.now();
  const run = () => {
    if (my !== job) return;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const c = j * res + i;
      if (!air[c]) continue;
      // jitter inside the pixel: anti-aliased edges for free
      const x = (i + rng()) * px, y = (j + rng()) * px;
      sum[c] += walk(dom, x, y, g, rng);
    }
    pass++;
    const img = new Float32Array(res * res);
    for (let c = 0; c < img.length; c++) img[c] = air[c] ? dom.Tamb + sum[c] / pass : NaN;
    self.postMessage({ type: 'image', job: m.job, res, img, pass, ms: performance.now() - t0 }, [img.buffer]);
    if (pass < (m.maxPasses || 128)) setTimeout(run, 0);
  };
  run();
};
