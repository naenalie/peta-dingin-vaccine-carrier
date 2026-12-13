// Transient finite-volume enthalpy solver for the carrier slice.
//
// State: enthalpy H per cell (J/m³). Phase change (ice packs melting, vials
// freezing) falls out of the H→T relation, so no front tracking is needed.
// Walls: Robin condition with overall coefficient U to the ambient air, in
// series with half a cell of conduction. Lid and floor: the same U, applied
// as a volumetric loss 2U/H because the slice is extruded over height H.

import { AIR, PACK, VIAL, packProps, airProps, vialProps, tempFromH, hFromT } from './materials.js';
import { PACK_STATES, insideRect, insideCircle } from './scene.js';

export class Grid {
  constructor(nx, ny, dx) {
    this.nx = nx; this.ny = ny; this.dx = dx;
    const n = nx * ny;
    this.mat = new Uint8Array(n);
    this.owner = new Int16Array(n).fill(-1); // index of pack or vial
    this.Cs = new Float64Array(n);
    this.Cl = new Float64Array(n);
    this.Lat = new Float64Array(n);
    this.ks = new Float64Array(n);
    this.kl = new Float64Array(n);
    this.H = new Float64Array(n);
    this.T = new Float64Array(n);
    this.k = new Float64Array(n);
  }
  setProps(i, p) {
    this.Cs[i] = p.Cs; this.Cl[i] = p.Cl; this.Lat[i] = p.Lat; this.ks[i] = p.ks; this.kl[i] = p.kl;
  }
  updateT() {
    const { H, T, k, Cs, Cl, Lat, ks, kl } = this;
    for (let i = 0; i < H.length; i++) {
      const h = H[i];
      let phi;
      if (h < 0) { T[i] = h / Cs[i]; phi = 0; }
      else if (h <= Lat[i]) { T[i] = 0; phi = Lat[i] > 0 ? h / Lat[i] : 1; }
      else { T[i] = (h - Lat[i]) / Cl[i]; phi = 1; }
      k[i] = ks[i] + (kl[i] - ks[i]) * phi;
    }
  }
  stableDt(safety = 0.2) {
    let m = Infinity;
    for (let i = 0; i < this.Cs.length; i++) {
      m = Math.min(m, this.Cs[i] / this.ks[i], this.Cl[i] / this.kl[i]);
    }
    return safety * this.dx * this.dx * m;
  }
}

// One explicit step. bc = { U, Tamb, lidLoss } (lidLoss in W/m³K).
export function step(g, dt, bc) {
  g.updateT();
  const { nx, ny, dx, T, k, H } = g;
  const inv = dt / (dx * dx);
  for (let y = 0; y < ny; y++) {
    const row = y * nx;
    for (let x = 0; x < nx; x++) {
      const i = row + x;
      if (x + 1 < nx) {
        const j = i + 1;
        const kf = (2 * k[i] * k[j]) / (k[i] + k[j]);
        const q = kf * (T[j] - T[i]) * inv;
        H[i] += q; H[j] -= q;
      }
      if (y + 1 < ny) {
        const j = i + nx;
        const kf = (2 * k[i] * k[j]) / (k[i] + k[j]);
        const q = kf * (T[j] - T[i]) * inv;
        H[i] += q; H[j] -= q;
      }
    }
  }
  if (bc.U > 0) {
    const wall = (i) => {
      const Ueff = 1 / (1 / bc.U + dx / (2 * k[i]));
      H[i] += Ueff * (bc.Tamb - T[i]) * dt / dx;
    };
    for (let x = 0; x < nx; x++) { wall(x); wall((ny - 1) * nx + x); }
    for (let y = 0; y < ny; y++) { wall(y * nx); wall(y * nx + nx - 1); }
  }
  if (bc.lidLoss > 0) {
    const c = bc.lidLoss * dt;
    for (let i = 0; i < H.length; i++) H[i] += c * (bc.Tamb - T[i]);
  }
}

// Freezer model for one pack: a bare pack slice (w × h cross-section, height
// Hgt) starting at T0, in still freezer air at Tf with film coefficient h.
// Returns the enthalpy field on the pack's own nx × ny grid.
const freezeCache = new Map();
export function packFreezeField(nx, ny, dx, Hgt, hours, Tf, T0 = 25, hFilm = 8) {
  const key = [nx, ny, dx, Hgt, hours, Tf, T0, hFilm].join('|');
  if (freezeCache.has(key)) return freezeCache.get(key);
  const g = new Grid(nx, ny, dx);
  const p = packProps();
  for (let i = 0; i < nx * ny; i++) { g.mat[i] = PACK; g.setProps(i, p); g.H[i] = hFromT(T0, p.Cs, p.Cl, p.Lat); }
  const dt = g.stableDt();
  const bc = { U: hFilm, Tamb: Tf, lidLoss: (2 * hFilm) / Hgt };
  const steps = Math.ceil((hours * 3600) / dt);
  const dts = (hours * 3600) / steps;
  for (let s = 0; s < steps; s++) step(g, dts, bc);
  const out = Float64Array.from(g.H);
  freezeCache.set(key, out);
  return out;
}

// Mean ice fraction of a pack enthalpy field (for reporting).
export function iceFraction(Hfield) {
  const p = packProps();
  let s = 0;
  for (const h of Hfield) s += h < 0 ? 1 : h > p.Lat ? 0 : 1 - h / p.Lat;
  return s / Hfield.length;
}

export function buildGrid(scene, dx) {
  const nx = Math.round(scene.W / dx), ny = Math.round(scene.D / dx);
  const g = new Grid(nx, ny, dx);
  const air = airProps(), pk = packProps();
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const i = y * nx + x;
      const px = (x + 0.5) * dx, py = (y + 0.5) * dx;
      g.mat[i] = AIR; g.setProps(i, air); g.H[i] = hFromT(scene.airStart, air.Cs, air.Cl, air.Lat);
      scene.packs.forEach((p, pi) => {
        if (insideRect(px, py, p)) { g.mat[i] = PACK; g.owner[i] = pi; g.setProps(i, pk); }
      });
      scene.vials.forEach((v, vi) => {
        if (insideCircle(px, py, v)) {
          const vp = vialProps(v.r, scene.H, scene.vialWaterML);
          g.mat[i] = VIAL; g.owner[i] = vi; g.setProps(i, vp);
          g.H[i] = hFromT(v.T0, vp.Cs, vp.Cl, vp.Lat);
        }
      });
    }
  }
  // Pack initial enthalpy per state.
  scene.packs.forEach((p, pi) => {
    const st = PACK_STATES[p.state];
    const x0 = Math.round(p.x / dx), y0 = Math.round(p.y / dx);
    const pnx = Math.round(p.w / dx), pny = Math.round(p.h / dx);
    let field = null;
    if (st.kind === 'partial') field = packFreezeField(pnx, pny, dx, scene.H, st.hours, st.freezerT, scene.packStartC ?? 25, scene.freezerFilm ?? 8);
    for (let i = 0; i < g.mat.length; i++) {
      if (g.mat[i] !== PACK || g.owner[i] !== pi) continue;
      if (st.kind === 'frozen') g.H[i] = hFromT(st.T, pk.Cs, pk.Cl, pk.Lat);
      else if (st.kind === 'liquid') g.H[i] = hFromT(st.T, pk.Cs, pk.Cl, pk.Lat);
      else if (st.kind === 'conditioned') g.H[i] = st.liquidFraction * pk.Lat;
      else {
        const lx = Math.min(pnx - 1, Math.max(0, (i % nx) - x0));
        const ly = Math.min(pny - 1, Math.max(0, Math.floor(i / nx) - y0));
        g.H[i] = field[ly * pnx + lx];
      }
    }
  });
  g.updateT();
  return g;
}

// Runs the carrier until tEndH hours or until every vial is above stopAboveC
// (after having been below it). Records frames every frameEveryS seconds and
// vial means every seriesEveryS seconds.
export function simulate(scene, opts = {}) {
  const dx = opts.dx ?? 0.004;
  const tEnd = (opts.tEndH ?? 72) * 3600;
  const frameEvery = opts.frameEveryS ?? 600;
  const seriesEvery = opts.seriesEveryS ?? 60;
  const stopAbove = opts.stopAboveC ?? 10;
  const keepFrames = opts.keepFrames ?? true;
  const g = buildGrid(scene, dx);
  const dt = g.stableDt();
  const bc = { U: scene.U, Tamb: scene.ambient, lidLoss: (2 * scene.U) / scene.H };
  const nv = scene.vials.length;
  const cells = Array.from({ length: nv }, () => []);
  for (let i = 0; i < g.mat.length; i++) if (g.mat[i] === VIAL) cells[g.owner[i]].push(i);
  const series = { t: [], T: Array.from({ length: nv }, () => []) };
  const frames = [];
  const crossed = new Array(nv).fill(false);
  const record = (t) => {
    series.t.push(t / 3600);
    for (let v = 0; v < nv; v++) {
      let s = 0; for (const i of cells[v]) s += g.T[i];
      const m = cells[v].length ? s / cells[v].length : NaN;
      series.T[v].push(m);
      if (m > stopAbove) crossed[v] = true;
    }
  };
  let t = 0, nextSeries = 0, nextFrame = 0;
  const t0 = Date.now();
  while (t <= tEnd) {
    if (t >= nextSeries) { g.updateT(); record(t); nextSeries += seriesEvery; }
    if (keepFrames && t >= nextFrame) { g.updateT(); frames.push({ t: t / 3600, T: Float32Array.from(g.T) }); nextFrame += frameEvery; }
    if (opts.earlyStop !== false && nv > 0 && crossed.every(Boolean) && t > 3600) break;
    step(g, dt, bc);
    t += dt;
    if (opts.onProgress && Math.random() < 0.0005) opts.onProgress(t / tEnd);
  }
  g.updateT();
  if (keepFrames) frames.push({ t: t / 3600, T: Float32Array.from(g.T) });
  return {
    nx: g.nx, ny: g.ny, dx, dt, mat: g.mat, owner: g.owner, frames, series,
    stats: vialStats(scene, series, stopAbove),
    runtimeMs: Date.now() - t0,
    simHours: t / 3600,
  };
}

export function vialStats(scene, series, endpoint = 10) {
  return scene.vials.map((v, vi) => {
    const T = series.T[vi], t = series.t;
    let minT = Infinity, below0 = 0, belowM05 = 0, inRange = 0, coldLife = null;
    for (let i = 0; i < T.length; i++) {
      const dtH = i + 1 < t.length ? t[i + 1] - t[i] : 0;
      minT = Math.min(minT, T[i]);
      if (T[i] < 0) below0 += dtH;
      if (T[i] <= -0.5) belowM05 += dtH;
      if (T[i] >= 2 && T[i] <= 8) inRange += dtH;
      if (coldLife === null && T[i] > endpoint) {
        // linear interpolation of the crossing
        if (i === 0) coldLife = 0;
        else coldLife = t[i - 1] + ((endpoint - T[i - 1]) / (T[i] - T[i - 1])) * (t[i] - t[i - 1]);
      }
    }
    return {
      id: v.id, label: v.label, minT, hoursBelow0: below0, hoursAtOrBelowMinus05: belowM05,
      hours2to8: inRange, coldLifeH: coldLife, freezeRisk: minT <= -0.5,
    };
  });
}
