// Grid-free air temperature with Walk on Stars + Robin walls
// (Miller, Sawhney, Crane, Gkioulekas, "Walkin' Robin: Walk on Stars with
// Robin Boundary Conditions", SIGGRAPH 2024), restricted to 2-D Laplace.
//
// Why Laplace for the air: air holds almost no heat, so between the solid
// objects (packs, vials) its temperature settles in seconds and satisfies
// ∇²T = 0 with
//   T = surface temperature of each pack / vial  (Dirichlet), and
//   −k ∂T/∂n = U (T − Tamb) on bare carrier walls (Robin, μ = U/k).
// We solve for u = T − Tamb, so a walk killed on a Robin wall scores 0.
//
// Domain: rectangle [0,W]×[0,D] minus rectangles and discs.

import { sdRect, sdCircle } from './scene.js';

// Walls: 0 top (y=0), 1 right (x=W), 2 bottom (y=D), 3 left (x=0).
// Inward normals.
const NIN = [[0, 1], [-1, 0], [0, -1], [1, 0]];

export function makeDomain(scene, opts = {}) {
  const muDefault = scene.U / (opts.kAir ?? 0.1);
  return {
    W: scene.W, D: scene.D,
    rects: scene.packs.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h })),
    discs: scene.vials.map((v) => ({ x: v.x, y: v.y, r: v.r })),
    mu: opts.mu ?? [muDefault, muDefault, muDefault, muDefault],
    Tamb: scene.ambient,
  };
}

// Distance to the nearest Dirichlet body and which one.
export function nearestBody(dom, x, y) {
  let d = Infinity, kind = -1, idx = -1;
  for (let i = 0; i < dom.rects.length; i++) {
    const s = sdRect(x, y, dom.rects[i]);
    if (s < d) { d = s; kind = 0; idx = i; }
  }
  for (let i = 0; i < dom.discs.length; i++) {
    const s = sdCircle(x, y, dom.discs[i]);
    if (s < d) { d = s; kind = 1; idx = i; }
  }
  return { d, kind, idx };
}

function wallDist(dom, w, x, y) {
  return w === 0 ? y : w === 1 ? dom.W - x : w === 2 ? dom.D - y : x;
}

// Largest radius keeping the Robin reflectance in [0,1] for one wall
// (Walkin' Robin eq. 36, 2-D): R ≤ (h/c)·exp(c²/(μh)), c = cosθ.
export function robinRadius(dom, w, x, y) {
  const mu = dom.mu[w];
  if (!(mu > 0)) return Infinity;
  const h = wallDist(dom, w, x, y);
  // segment end points along the wall, in the wall's tangent coordinate
  const along = w === 0 || w === 2 ? x : y;
  const len = w === 0 || w === 2 ? dom.W : dom.D;
  const a = -along, b = len - along; // offsets of the ends from the foot point
  const near = a <= 0 && b >= 0 ? 0 : Math.min(Math.abs(a), Math.abs(b));
  const far = Math.max(Math.abs(a), Math.abs(b));
  const cmax = near === 0 ? 1 : h / Math.hypot(h, near);
  const cmin = h / Math.hypot(h, far);
  let c = Math.sqrt((mu * h) / 2);
  c = Math.min(cmax, Math.max(cmin, c));
  return (h / c) * Math.exp((c * c) / (mu * h));
}

// Ray x + s·v against wall w (s > 0); returns s or Infinity.
function rayWall(dom, w, x, y, vx, vy) {
  let s;
  if (w === 0) s = vy < 0 ? -y / vy : Infinity;
  else if (w === 2) s = vy > 0 ? (dom.D - y) / vy : Infinity;
  else if (w === 1) s = vx > 0 ? (dom.W - x) / vx : Infinity;
  else s = vx < 0 ? -x / vx : Infinity;
  return s > 1e-12 ? s : Infinity;
}

// One walk. g(kind, idx, x, y) gives the Dirichlet temperature at a surface
// point. rng() returns uniforms in [0,1). Returns an estimate of T − Tamb.
export function walk(dom, x0, y0, g, rng, opts = {}) {
  const eps = opts.eps ?? 1e-5;
  const maxSteps = opts.maxSteps ?? 512;
  let x = x0, y = y0, onWall = -1;
  for (let k = 0; k < maxSteps; k++) {
    const nb = nearestBody(dom, x, y);
    if (nb.d < eps) return g(nb.kind, nb.idx, x, y) - dom.Tamb;
    let R = nb.d;
    // On a Robin wall the bound (eq. 35) collapses to 0 because points of the
    // same flat wall have cosθ = 0; following the paper we clamp to ε, which
    // leaves out only the wall's own Robin term inside the ε-disc.
    if (onWall >= 0 && dom.mu[onWall] > 0) R = Math.min(R, eps);
    for (let w = 0; w < 4; w++) if (w !== onWall) R = Math.min(R, robinRadius(dom, w, x, y));
    R = Math.max(R, eps);
    const a = 2 * Math.PI * rng();
    let vx = Math.cos(a), vy = Math.sin(a);
    if (onWall >= 0 && vx * NIN[onWall][0] + vy * NIN[onWall][1] < 0) { vx = -vx; vy = -vy; }
    let sHit = Infinity, wHit = -1;
    for (let w = 0; w < 4; w++) {
      if (w === onWall) continue;
      const s = rayWall(dom, w, x, y, vx, vy);
      if (s < sHit) { sHit = s; wHit = w; }
    }
    if (sHit < R) {
      const mu = dom.mu[wHit];
      if (mu > 0) {
        const cos = Math.abs(vx * NIN[wHit][0] + vy * NIN[wHit][1]);
        let rho = 1 - mu * (sHit / cos) * Math.log(R / sHit);
        rho = Math.min(1, Math.max(0, rho));
        if (rng() >= rho) return 0; // absorbed: heat leaves to ambient
      }
      x += sHit * vx; y += sHit * vy;
      // snap exactly onto the wall
      if (wHit === 0) y = 0; else if (wHit === 2) y = dom.D; else if (wHit === 1) x = dom.W; else x = 0;
      onWall = wHit;
    } else {
      x += R * vx; y += R * vy;
      onWall = -1;
    }
  }
  const nb = nearestBody(dom, x, y);
  return nb.kind >= 0 ? g(nb.kind, nb.idx, x, y) - dom.Tamb : 0;
}

// Mean and standard error of n walks from one point.
export function estimate(dom, x, y, g, rng, n, opts) {
  let s = 0, s2 = 0;
  for (let i = 0; i < n; i++) {
    const u = walk(dom, x, y, g, rng, opts);
    s += u; s2 += u * u;
  }
  const m = s / n;
  const varr = Math.max(0, s2 / n - m * m);
  return { T: dom.Tamb + m, se: Math.sqrt(varr / n) };
}

// Small deterministic RNG (mulberry32) so tests and benchmarks repeat.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Surface temperature from an FV frame: temperature of the cell just inside
// the body at the closest point.
export function frameSampler(dom, frame, nx, ny, dx) {
  return (kind, idx, x, y) => {
    let cx = x, cy = y;
    if (kind === 0) {
      const r = dom.rects[idx];
      cx = Math.min(r.x + r.w - dx / 2, Math.max(r.x + dx / 2, x));
      cy = Math.min(r.y + r.h - dx / 2, Math.max(r.y + dx / 2, y));
    } else {
      const c = dom.discs[idx];
      const dd = Math.hypot(x - c.x, y - c.y) || 1;
      const rr = Math.max(0, c.r - dx / 2);
      cx = c.x + ((x - c.x) / dd) * rr; cy = c.y + ((y - c.y) / dd) * rr;
    }
    const i = Math.min(nx - 1, Math.max(0, Math.floor(cx / dx)));
    const j = Math.min(ny - 1, Math.max(0, Math.floor(cy / dx)));
    return frame[j * nx + i];
  };
}
