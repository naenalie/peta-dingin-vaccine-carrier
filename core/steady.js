// Steady air field on a grid, for checking the Walk on Stars estimator.
// Bodies (packs, vials) are held at fixed temperatures; air cells solve
// ∇²T = 0 with Robin walls −k∂T/∂n = U(T − Tamb). Red-black SOR.
import { insideRect, insideCircle } from './scene.js';

export function steadyAir(dom, bodyT, dx, opts = {}) {
  const nx = Math.round(dom.W / dx), ny = Math.round(dom.D / dx);
  const fixed = new Uint8Array(nx * ny);
  const T = new Float64Array(nx * ny).fill(dom.Tamb);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const px = (i + 0.5) * dx, py = (j + 0.5) * dx, c = j * nx + i;
    dom.rects.forEach((r, k) => { if (insideRect(px, py, r)) { fixed[c] = 1; T[c] = bodyT(0, k); } });
    dom.discs.forEach((d, k) => { if (insideCircle(px, py, d)) { fixed[c] = 1; T[c] = bodyT(1, k); } });
  }
  const kAir = opts.kAir ?? 0.1;
  // Robin wall as a conductance from the cell centre (half cell of air) to
  // ambient: G = 1 / (dx/(2k) + 1/U) per unit area, U = μ k.
  const Gw = (w) => { const U = dom.mu[w] * kAir; return U > 0 ? 1 / (dx / (2 * kAir) + 1 / U) : 0; };
  const G = [Gw(0), Gw(1), Gw(2), Gw(3)];
  const omega = opts.omega ?? 1.9, iters = opts.iters ?? 20000, tol = opts.tol ?? 1e-7;
  for (let it = 0; it < iters; it++) {
    let maxd = 0;
    for (let color = 0; color < 2; color++) {
      for (let j = 0; j < ny; j++) for (let i = (j + color) & 1; i < nx; i += 2) {
        const c = j * nx + i;
        if (fixed[c]) continue;
        let num = 0, den = 0;
        const kk = kAir / dx; // face conductance per unit area
        if (i > 0) { num += kk * T[c - 1]; den += kk; } else if (G[3]) { num += G[3] * dom.Tamb; den += G[3]; }
        if (i < nx - 1) { num += kk * T[c + 1]; den += kk; } else if (G[1]) { num += G[1] * dom.Tamb; den += G[1]; }
        if (j > 0) { num += kk * T[c - nx]; den += kk; } else if (G[0]) { num += G[0] * dom.Tamb; den += G[0]; }
        if (j < ny - 1) { num += kk * T[c + nx]; den += kk; } else if (G[2]) { num += G[2] * dom.Tamb; den += G[2]; }
        const nv = num / den;
        const d = nv - T[c];
        T[c] += omega * d;
        if (Math.abs(d) > maxd) maxd = Math.abs(d);
      }
    }
    if (maxd < tol) break;
  }
  return { nx, ny, dx, T, fixed, at: (x, y) => T[Math.min(ny - 1, Math.floor(y / dx)) * nx + Math.min(nx - 1, Math.floor(x / dx))] };
}
