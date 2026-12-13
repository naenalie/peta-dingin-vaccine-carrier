import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimate, mulberry32, robinRadius } from '../core/wos.js';
import { steadyAir } from '../core/steady.js';

// Strip x∈[a,L]: u(a)=1 (Dirichlet body), Robin at x=L, insulated top/bottom.
// Exact: u = 1 − β(x−a)/(1+β(L−a)).
function strip(beta) {
  return { W: 1, D: 1, rects: [{ x: 0, y: 0, w: 0.1, h: 1 }], discs: [], mu: [0, beta, 0, 0], Tamb: 0 };
}
for (const beta of [0.5, 3, 1000]) {
  test(`Robin strip matches the exact solution (β=${beta})`, () => {
    const dom = strip(beta), rng = mulberry32(11);
    for (const x of [0.3, 0.7, 0.99]) {
      const e = estimate(dom, x, 0.5, () => 1, rng, 6000);
      const exact = 1 - (beta * (x - 0.1)) / (1 + beta * 0.9);
      assert.ok(Math.abs(e.T - exact) < 4 * e.se + 0.01, `x=${x}: ${e.T} vs ${exact} (se ${e.se})`);
    }
  });
}

test('insulated walls (β→0) give the body temperature everywhere', () => {
  const e = estimate(strip(0), 0.8, 0.4, () => 1, mulberry32(2), 500);
  assert.ok(Math.abs(e.T - 1) < 1e-9);
});

test('Robin radius keeps reflectance non-negative on the wall', () => {
  const dom = strip(5);
  for (const [x, y] of [[0.5, 0.5], [0.99, 0.2], [0.999, 0.999]]) {
    const R = robinRadius(dom, 1, x, y);
    const h = 1 - x;
    // worst point on the wall inside the ball: r = R e^{-1/2} if reachable
    for (let r = h * 1.0001; r < R; r += (R - h) / 200) {
      const c = h / r;
      assert.ok(5 * (r / c) * Math.log(R / r) <= 1 + 1e-9);
    }
  }
});

test('Walk on Stars agrees with a 1 mm grid solution in a carrier-like scene', () => {
  const dom = {
    W: 0.2, D: 0.2,
    rects: [{ x: 0, y: 0, w: 0.03, h: 0.2 }, { x: 0.17, y: 0, w: 0.03, h: 0.12 }],
    discs: [{ x: 0.1, y: 0.1, r: 0.012 }],
    mu: [7.6, 7.6, 7.6, 7.6], Tamb: 43,
  };
  const bodyT = (k, i) => (k === 0 ? (i === 0 ? -5 : 0) : 6);
  const st = steadyAir(dom, bodyT, 0.001);
  const rng = mulberry32(5);
  for (const [x, y] of [[0.05, 0.05], [0.15, 0.15], [0.18, 0.18], [0.1, 0.19]]) {
    const e = estimate(dom, x, y, bodyT, rng, 6000);
    assert.ok(Math.abs(e.T - st.at(x, y)) < 4 * e.se + 0.15, `(${x},${y}) wos ${e.T.toFixed(2)} grid ${st.at(x, y).toFixed(2)}`);
  }
});
