import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Grid, step, simulate, buildGrid } from '../core/fv.js';
import { packProps, airProps, hFromT, AIR_PROPS, PACK } from '../core/materials.js';
import { defaultScene, validateScene } from '../core/scene.js';

test('closed box conserves energy and reaches the mixing temperature', () => {
  const g = new Grid(20, 20, 0.004), p = packProps(), a = airProps();
  for (let i = 0; i < 400; i++) {
    const isPack = i % 20 < 5;
    g.setProps(i, isPack ? p : a);
    g.H[i] = isPack ? hFromT(-10, p.Cs, p.Cl, p.Lat) : hFromT(20, a.Cs, a.Cl, a.Lat);
  }
  const E0 = g.H.reduce((s, x) => s + x, 0);
  const dt = g.stableDt();
  for (let s = 0; s < 20000; s++) step(g, dt, { U: 0, Tamb: 0, lidLoss: 0 });
  const E1 = g.H.reduce((s, x) => s + x, 0);
  assert.ok(Math.abs(E1 - E0) / Math.abs(E0) < 1e-9);
  g.updateT();
  // sensible heat of the air cannot melt the ice: everything ends at or below 0
  const Tmax = Math.max(...g.T);
  assert.ok(Tmax < 0.05 && Tmax > -10);
});

test('stored heat changes exactly by the heat that crosses walls, lid and floor', () => {
  const s = defaultScene('beku25');
  const g = buildGrid(s, 0.005);
  const dt = g.stableDt();
  const bc = { U: s.U, Tamb: s.ambient, lidLoss: (2 * s.U) / s.H };
  const { nx, ny, dx } = g;
  const E0 = g.H.reduce((a, b) => a + b, 0);
  let expected = 0;
  for (let k = 0; k < 2000; k++) {
    g.updateT();
    for (let i = 0; i < nx * ny; i++) {
      const x = i % nx, y = Math.floor(i / nx);
      const faces = (x === 0) + (x === nx - 1) + (y === 0) + (y === ny - 1);
      const Ueff = 1 / (1 / bc.U + dx / (2 * g.k[i]));
      expected += faces * Ueff * (bc.Tamb - g.T[i]) * dt / dx + bc.lidLoss * dt * (bc.Tamb - g.T[i]);
    }
    step(g, dt, bc);
  }
  const E1 = g.H.reduce((a, b) => a + b, 0);
  assert.ok(expected > 0, 'the warm room must heat the box');
  assert.ok(Math.abs(E1 - E0 - expected) / expected < 1e-9);
});

test('frozen packs keep the centre vial cold far longer than cool water packs', () => {
  const life = (st) => simulate(defaultScene(st), { dx: 0.005, keepFrames: false }).stats[0].coldLifeH;
  const frozen = life('beku25'), cool = life('dingin5');
  assert.ok(frozen > 30, `frozen ${frozen}`);
  assert.ok(cool < 1, `cool ${cool}`);
});

test('corner vial touching two −25 °C packs freezes, as in the PATH test', () => {
  const r = simulate(defaultScene('beku25'), { dx: 0.005, keepFrames: false, tEndH: 12, earlyStop: false });
  const corner = r.stats.find((v) => v.label === 'Sudut');
  assert.ok(corner.freezeRisk && corner.minT < -5);
});

test('result barely depends on the raised air heat capacity', () => {
  const life = () => simulate(defaultScene('beku25'), { dx: 0.005, keepFrames: false }).stats[0].coldLifeH;
  const C0 = AIR_PROPS.C;
  const a = life();
  AIR_PROPS.C = C0 / 2;
  const b = life();
  AIR_PROPS.C = C0;
  assert.ok(Math.abs(a - b) / a < 0.02, `${a} vs ${b}`);
});

test('grid refinement changes cold life by under 3 %', () => {
  const life = (dx) => simulate(defaultScene('beku25'), { dx, keepFrames: false }).stats[0].coldLifeH;
  const a = life(0.005), b = life(0.004);
  assert.ok(Math.abs(a - b) / b < 0.03, `${a} vs ${b}`);
});

test('default scene is valid and packs fill 0.6 L each', () => {
  const s = defaultScene();
  assert.deepEqual(validateScene(s), []);
  for (const p of s.packs) assert.ok(Math.abs(p.w * p.h * s.H - 0.0006) < 2e-5);
  const g = buildGrid(s, 0.004);
  assert.ok(g.mat.some((m) => m === PACK));
});
