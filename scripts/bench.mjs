// Speed of both solvers and Walk on Stars convergence against a 1 mm grid.
import { writeFileSync, mkdirSync } from 'node:fs';
import { defaultScene } from '../core/scene.js';
import { simulate } from '../core/fv.js';
import { makeDomain, estimate, walk, mulberry32, frameSampler } from '../core/wos.js';
import { steadyAir } from '../core/steady.js';

const out = { node: process.version, date: new Date().toISOString().slice(0, 10) };

// 1. Transient solver cost.
out.fv = [];
for (const dx of [0.005, 0.004, 0.003]) {
  const r = simulate(defaultScene('beku25'), { dx, keepFrames: false });
  out.fv.push({ dxMm: dx * 1000, cells: r.nx * r.ny, dtS: +r.dt.toFixed(2), simHours: +r.simHours.toFixed(1), runtimeMs: r.runtimeMs, centreColdLifeH: +r.stats[0].coldLifeH.toFixed(2) });
}

// 2. Walk on Stars vs grid on the 12 h frame of the default run.
const s = defaultScene('beku25');
const run = simulate(s, { dx: 0.004, frameEveryS: 3600 });
const frame = run.frames.find((f) => f.t >= 12) ?? run.frames.at(-1);
const dom = makeDomain(s);
const g = frameSampler(dom, frame.T, run.nx, run.ny, run.dx);
// Grid reference: bodies held at their mean surface temperature from the frame.
const bodyMean = (kind, idx) => {
  let sum = 0, n = 0;
  for (let a = 0; a < 64; a++) {
    const b = kind === 0 ? dom.rects[idx] : dom.discs[idx];
    let x, y;
    if (kind === 1) { x = b.x + b.r * Math.cos(a / 64 * 2 * Math.PI); y = b.y + b.r * Math.sin(a / 64 * 2 * Math.PI); }
    else { const t = a / 64; x = b.x + t * b.w; y = b.y + (a % 2) * b.h; }
    sum += g(kind, idx, x, y); n++;
  }
  return sum / n;
};
const gConst = (kind, idx) => bodyMean(kind, idx);
const ref = steadyAir(dom, gConst, 0.001);
const rng = mulberry32(3);
const pts = [];
for (let i = 0; i < 40; i++) {
  const x = 0.035 + rng() * 0.13, y = 0.035 + rng() * 0.13;
  if (dom.discs.some((d) => Math.hypot(d.x - x, d.y - y) < d.r + 0.004)) continue;
  pts.push([x, y]);
}
out.wos = [];
for (const n of [16, 64, 256, 1024]) {
  let e2 = 0; const t0 = performance.now();
  for (const [x, y] of pts) e2 += (estimate(dom, x, y, gConst, rng, n).T - ref.at(x, y)) ** 2;
  out.wos.push({ walksPerPoint: n, points: pts.length, rmseC: +Math.sqrt(e2 / pts.length).toFixed(3), msPerPoint: +((performance.now() - t0) / pts.length).toFixed(2) });
}
// throughput
{
  const t0 = performance.now(); let k = 0;
  while (performance.now() - t0 < 1000) { walk(dom, 0.1, 0.06, g, rng); k++; }
  out.walksPerSecond = k;
}
mkdirSync('results', { recursive: true });
writeFileSync('results/bench.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
