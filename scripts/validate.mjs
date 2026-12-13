// Calibrates the one free parameter (wall U) on PATH's −25 °C case, then
// predicts the other five PATH conditions and the vial-position results.
// Writes results/calibration.json, results/validation.json, results/validation.md
import { writeFileSync, mkdirSync } from 'node:fs';
import { defaultScene } from '../core/scene.js';
import { simulate, packFreezeField, iceFraction } from '../core/fv.js';

const PATH = {
  // PATH (2019) Vaccine Carrier Cold Life and Vial Freezing, AOV AVC-46,
  // +43 °C, mean of 3 carriers, hours until the vial reaches +10 °C.
  beku25: { mean: 47.3, sd: 0.9 },
  beku10: { mean: 42.9, sd: 1.2 },
  parsial2: { mean: 4.5, sd: 1.1 },
  parsial4: { mean: 7.9, sd: 1.3 },
  parsial6: { mean: 25.3, sd: 2.0 },
  dingin5: { mean: 0.2, sd: 0.1 },
};
const quick = process.argv.includes('--quick');
const dx = quick ? 0.005 : 0.004;

function centerLife(state, U, extra = {}) {
  const s = Object.assign(defaultScene(state), extra);
  s.U = U;
  const r = simulate(s, { dx, keepFrames: false, tEndH: 90 });
  return { life: r.stats[0].coldLifeH ?? Infinity, r };
}

// Bisection: cold life falls as U rises.
let lo = 0.2, hi = 2.0;
for (let i = 0; i < (quick ? 8 : 14); i++) {
  const mid = (lo + hi) / 2;
  if (centerLife('beku25', mid).life > PATH.beku25.mean) lo = mid; else hi = mid;
}
const U = (lo + hi) / 2;
mkdirSync('results', { recursive: true });

const rows = [];
for (const st of Object.keys(PATH)) {
  const t0 = Date.now();
  const { life, r } = centerLife(st, U, { freezerFilm: 8 });
  rows.push({ state: st, measured: PATH[st].mean, sd: PATH[st].sd, simulated: +life.toFixed(2), err: +(life - PATH[st].mean).toFixed(2), calibrated: st === 'beku25', ms: Date.now() - t0, corner: r.stats[1] });
}
// Freezer film: the PATH report does not give the freezer air speed or
// loading, so h is unknown. Fit it (second parameter) on the three
// partial-freezing cases and report the fit, not a prediction.
let best = { h: 8, rmse: Infinity };
for (let h = 3; h <= 8.001; h += quick ? 1 : 0.5) {
  let e2 = 0;
  for (const st of ['parsial2', 'parsial4', 'parsial6']) e2 += (centerLife(st, U, { freezerFilm: h }).life - PATH[st].mean) ** 2;
  const rmse = Math.sqrt(e2 / 3);
  if (rmse < best.rmse) best = { h: +h.toFixed(2), rmse };
}
for (const r of rows) r.simulatedFittedFreezer = r.state.startsWith('parsial') ? +centerLife(r.state, U, { freezerFilm: best.h }).life.toFixed(2) : r.simulated;
const sens = [];
for (const h of [4, best.h, 8]) {
  for (const st of ['parsial2', 'parsial4', 'parsial6']) {
    const { life } = centerLife(st, U, { freezerFilm: h });
    const s = defaultScene(st);
    const hours = { parsial2: 2, parsial4: 4, parsial6: 6 }[st];
    const f = packFreezeField(Math.round(s.packs[0].w / dx), Math.round(s.packs[0].h / dx), dx, s.H, hours, -30, 25, h);
    sens.push({ freezerFilm: h, state: st, simulated: +life.toFixed(2), measured: PATH[st].mean, iceFraction: +iceFraction(f).toFixed(3) });
  }
}
// Vial position (PATH: corner vial touching two packs vs centre vial).
const pos = [];
for (const st of ['beku25', 'beku10']) {
  const s = defaultScene(st); s.U = U;
  const r = simulate(s, { dx, keepFrames: false, tEndH: 90 });
  for (const v of r.stats) pos.push({ state: st, vial: v.label, minT: +v.minT.toFixed(2), hoursBelow0: +v.hoursBelow0.toFixed(2), freezeRisk: v.freezeRisk });
}
writeFileSync('results/calibration.json', JSON.stringify({ U: +U.toFixed(4), freezerFilm: best.h, dx, targets: ['PATH −25 °C, centre vial, 47.3 h (fits U)', 'PATH partial freezing 2/4/6 h at −30 °C (fits freezer film h)'], date: new Date().toISOString().slice(0, 10) }, null, 2));
const out = { U, freezerFilm: best.h, freezerRmse: best.rmse, dx, rows, sens, pos };
writeFileSync('results/validation.json', JSON.stringify(out, null, 2));

const f = (x) => (Number.isFinite(x) ? x.toFixed(1) : '—');
let md = `# Validation against PATH (2019) lab data\n\nCold life = hours until the centre vial passes +10 °C, ambient +43 °C. Wall U = ${U.toFixed(3)} W/m²K is fitted on the −25 °C case only. "Predicted" uses a freezer film h = 8 W/m²K chosen before looking at the data; the last column uses h fitted on the three partial-freezing rows (so those three are fits, not predictions). Grid ${dx * 1000} mm.\n\n`;
md += '| Water-pack preparation | Measured (h, mean ± sd) | Predicted (h) | Error (h) | With fitted freezer h (h) |\n|---|---|---|---|---|\n';
for (const r of rows) md += `| ${r.state}${r.calibrated ? ' (U fitted here)' : ''} | ${r.measured} ± ${r.sd} | ${f(r.simulated)} | ${r.calibrated ? '0 by construction' : (r.err > 0 ? '+' : '') + r.err.toFixed(1)} | ${f(r.simulatedFittedFreezer)} |\n`;
md += `\n## Freezer assumption (partial freezing)\n\nBest fit on the three partial cases: h = ${best.h} W/m²K, RMSE ${best.rmse.toFixed(1)} h. The app uses the fitted value.\n\n` + '| Freezer film h (W/m²K) | Case | Ice fraction after freezer | Simulated (h) | Measured (h) |\n|---|---|---|---|---|\n';
for (const s of sens) md += `| ${s.freezerFilm} | ${s.state} | ${(s.iceFraction * 100).toFixed(0)} % | ${f(s.simulated)} | ${s.measured} |\n`;
md += '\n## Vial position\n\n| Packs | Vial | Lowest vial temp (°C) | Hours below 0 °C |\n|---|---|---|---|\n';
for (const p of pos) md += `| ${p.state} | ${p.vial} | ${p.minT.toFixed(1)} | ${p.hoursBelow0.toFixed(1)} |\n`;
writeFileSync('results/validation.md', md);
console.log(md);
