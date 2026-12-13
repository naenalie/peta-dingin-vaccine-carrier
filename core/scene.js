// Scene description for a 2-D top-view slice of a vaccine carrier.
// All lengths in metres, temperatures in °C.
//
// The slice is extruded over the inner height `H`, so every cell stands for a
// column of height H. Objects shorter than H (a 10 mL vial holding 5 mL of
// water) get their heat capacity and latent heat scaled so their thermal mass
// is the real one (see materials.js).

export const PACK_STATES = {
  beku25: { label: 'Beku penuh, freezer −25 °C', kind: 'frozen', T: -25 },
  beku10: { label: 'Beku penuh, freezer −10 °C', kind: 'frozen', T: -10 },
  kondisi: { label: 'Dikondisikan (es mulai cair, 0 °C)', kind: 'conditioned', liquidFraction: 0.1 },
  parsial2: { label: 'Beku sebagian: 2 jam di −30 °C', kind: 'partial', hours: 2, freezerT: -30 },
  parsial4: { label: 'Beku sebagian: 4 jam di −30 °C', kind: 'partial', hours: 4, freezerT: -30 },
  parsial6: { label: 'Beku sebagian: 6 jam di −30 °C', kind: 'partial', hours: 6, freezerT: -30 },
  dingin5: { label: 'Air dingin +5 °C (cool water pack)', kind: 'liquid', T: 5 },
};

// Long-range carrier close to the one PATH tested (AOV AVC-46, 2.5 L storage,
// four 0.6 L water packs). Packs stand in a pinwheel so every inner corner of
// the storage space touches two packs, as in the PATH "corner vial" test.
export function defaultScene(packState = 'beku25') {
  const L = 0.17; // pack length (m)
  const t = 0.03; // pack thickness (m)
  const S = L + t; // inner side of the cavity
  const H = 0.118; // inner height: 0.17*0.03*0.118 = 0.60 L per pack
  return {
    name: 'Carrier jarak jauh 2,5 L (mirip AVC-46)',
    W: S,
    D: S,
    H,
    ambient: 43,
    airStart: 7, // real air holds ~100 J; start it with the vials (see materials.js)
    U: 0.761, // W/m²K, fitted to PATH −25 °C (scripts/validate.mjs, results/calibration.json)
    packs: [
      { id: 'p1', x: 0, y: 0, w: L, h: t, state: packState },
      { id: 'p2', x: L, y: 0, w: t, h: L, state: packState },
      { id: 'p3', x: t, y: L, w: L, h: t, state: packState },
      { id: 'p4', x: 0, y: t, w: t, h: L, state: packState },
    ],
    vials: [
      { id: 'v1', x: S / 2, y: S / 2, r: 0.012, T0: 7, label: 'Tengah' },
      { id: 'v2', x: t + 0.012, y: t + 0.012, r: 0.012, T0: 7, label: 'Sudut' },
    ],
    vialWaterML: 5,
    packStartC: 25, // water pack temperature when it goes into the freezer
    freezerFilm: 4.5, // W/m²K, fitted to PATH partial-freezing cases (results/calibration.json)
  };
}

export function cloneScene(s) {
  return JSON.parse(JSON.stringify(s));
}

export function insideRect(px, py, r) {
  return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
}

export function insideCircle(px, py, c) {
  const dx = px - c.x, dy = py - c.y;
  return dx * dx + dy * dy <= c.r * c.r;
}

// Signed distance from a point to an axis-aligned rectangle (negative inside).
export function sdRect(px, py, r) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const qx = Math.abs(px - cx) - r.w / 2;
  const qy = Math.abs(py - cy) - r.h / 2;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0);
}

export function sdCircle(px, py, c) {
  return Math.hypot(px - c.x, py - c.y) - c.r;
}

// Checks that objects sit inside the cavity and do not overlap.
export function validateScene(s) {
  const errs = [];
  const eps = 1e-9;
  for (const p of s.packs) {
    if (p.x < -eps || p.y < -eps || p.x + p.w > s.W + eps || p.y + p.h > s.D + eps) errs.push(`${p.id} di luar carrier`);
  }
  for (const v of s.vials) {
    if (v.x - v.r < -eps || v.y - v.r < -eps || v.x + v.r > s.W + eps || v.y + v.r > s.D + eps) errs.push(`${v.id} di luar carrier`);
    for (const p of s.packs) if (sdRect(v.x, v.y, p) < v.r - 1e-6) errs.push(`${v.id} menembus ${p.id}`);
  }
  for (let i = 0; i < s.vials.length; i++) {
    for (let j = i + 1; j < s.vials.length; j++) {
      const a = s.vials[i], b = s.vials[j];
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 1e-6) errs.push(`${a.id} menembus ${b.id}`);
    }
  }
  return errs;
}
