import { defaultScene, cloneScene, validateScene, PACK_STATES, insideRect } from '../core/scene.js';

const $ = (id) => document.getElementById(id);
const view = $('view'), ctx = view.getContext('2d');
const chart = $('chart'), cctx = chart.getContext('2d');

const fmt = (x, d = 1) => Number(x).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

// ---------- colour scale ----------
const STOPS = [
  [-25, [27, 42, 107]], [-10, [47, 95, 179]], [-0.5, [126, 170, 224]], [0, [176, 210, 236]],
  [2, [226, 240, 238]], [5, [232, 242, 214]], [8, [214, 229, 170]], [10, [243, 214, 122]],
  [20, [232, 137, 58]], [43, [168, 44, 26]],
];
function colour(T) {
  if (!(T === T)) return [255, 255, 255];
  if (T <= STOPS[0][0]) return STOPS[0][1];
  for (let i = 1; i < STOPS.length; i++) {
    if (T <= STOPS[i][0]) {
      const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i];
      const f = (T - t0) / (t1 - t0);
      return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
    }
  }
  return STOPS[STOPS.length - 1][1];
}
function buildLegend() {
  const items = [[-12, 'beku, di bawah −0,5 °C (bergaris)'], [1, '0 sampai 2 °C'], [5, '2 sampai 8 °C (aman)'], [9, '8 sampai 10 °C'], [25, 'di atas 10 °C']];
  $('legend').innerHTML = items.map(([t, s]) => `<span><i style="background:rgb(${colour(t).map(Math.round).join(',')})"></i>${s}</span>`).join('');
}

// ---------- state ----------
let base = defaultScene('beku25');
let packsOn = base.packs.map(() => true);
let scene = cloneScene(base);
let selected = null; // vial id
let result = null;
let frameIdx = 0;
let wosImg = null, wosFor = -1, wosPass = 0, wosMs = 0, wosJob = 0;
let probe = null;
let vialCounter = 2;

const simWorker = new Worker(new URL('./sim-worker.js', import.meta.url), { type: 'module' });
const wosWorker = new Worker(new URL('./wos-worker.js', import.meta.url), { type: 'module' });

function simScene() {
  const s = cloneScene(scene);
  s.packs = scene.packs.filter((_, i) => packsOn[i]);
  return s;
}

// ---------- simulation ----------
let simId = 0, simTimer = null;
function requestSim() {
  clearTimeout(simTimer);
  simTimer = setTimeout(() => {
    simId++;
    $('busy').hidden = false;
    wosWorker.postMessage({ type: 'stop' });
    simWorker.postMessage({ id: simId, scene: simScene(), dx: $('fine').checked ? 0.004 : 0.005 });
  }, 250);
}
simWorker.onmessage = (e) => {
  const r = e.data;
  if (r.id !== simId) return;
  $('busy').hidden = true;
  if (!r.ok) { $('summary').textContent = 'Simulasi gagal: ' + r.error; return; }
  const hourBefore = result ? result.frames[frameIdx]?.t ?? 0 : 6;
  result = r;
  result.scene = simScene();
  const slider = $('time');
  slider.max = String(r.frames.length - 1);
  frameIdx = nearestFrame(hourBefore);
  slider.value = String(frameIdx);
  wosImg = null; wosFor = -1; probe = null; $('probe').textContent = '';
  renderResults();
  draw();
  kickWos();
};
function nearestFrame(h) {
  let best = 0;
  result.frames.forEach((f, i) => { if (Math.abs(f.t - h) < Math.abs(result.frames[best].t - h)) best = i; });
  return best;
}

// ---------- Walk on Stars ----------
let wosTimer = null;
function kickWos() {
  clearTimeout(wosTimer);
  if (!$('wos').checked || !result) { $('wosInfo').hidden = true; return; }
  wosTimer = setTimeout(() => {
    wosJob++;
    wosImg = null; wosFor = frameIdx;
    const f = result.frames[frameIdx];
    wosWorker.postMessage({ type: 'image', job: wosJob, scene: result.scene, frame: f.T, nx: result.nx, ny: result.ny, dx: result.dx, res: 140, maxPasses: 96, seed: 1 + frameIdx });
  }, 120);
}
wosWorker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'image') {
    if (m.job !== wosJob) return;
    wosImg = m; wosPass = m.pass; wosMs = m.ms;
    $('wosInfo').hidden = false;
    $('wosInfo').textContent = `Walk on Stars: ${m.pass} jalan acak per piksel udara, ${fmt(m.ms / 1000)} detik. Gambar makin halus seiring waktu.`;
    draw();
  } else if (m.type === 'probe') {
    probe = m;
    const ci = 1.96 * m.se;
    $('probe').textContent = `Titik (${fmt(m.x * 100)} cm, ${fmt(m.y * 100)} cm) pada jam ke-${fmt(result.frames[frameIdx].t)}: ${fmt(m.T)} °C ± ${fmt(ci, 2)} °C (95 %, ${m.walks} jalan acak, ${fmt(m.ms, 0)} ms).`;
    draw();
  }
};

// ---------- drawing ----------
const off = document.createElement('canvas');
const offW = document.createElement('canvas');
const hatch = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 10;
  const g = c.getContext('2d'); g.strokeStyle = '#0d1f5c'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(-2, 12); g.lineTo(12, -2); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(8, 12); g.lineTo(12, 8); g.stroke();
  return c;
})();

function S() { return view.width / scene.W; }

// Label on a small paper tag so it stays readable over dark (frozen) colours.
function tag(text, x, y, align) {
  const w = ctx.measureText(text).width;
  const left = align === 'center' ? x - w / 2 : x;
  ctx.fillStyle = '#fbfaf6';
  ctx.fillRect(left - 3, y - 11, w + 6, 15);
  ctx.fillStyle = '#1d1d1b';
  ctx.textAlign = 'left';
  ctx.fillText(text, left, y);
}

function drawField() {
  const { nx, ny } = result;
  const T = result.frames[frameIdx].T;
  off.width = nx; off.height = ny;
  const o = off.getContext('2d');
  const img = o.createImageData(nx, ny);
  for (let i = 0; i < nx * ny; i++) {
    const c = colour(T[i]);
    img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = 255;
  }
  o.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, view.width, view.height);

  let cold = (x, y) => T[Math.min(ny - 1, Math.floor(y * ny)) * nx + Math.min(nx - 1, Math.floor(x * nx))] <= -0.5;
  if ($('wos').checked && wosImg && wosFor === frameIdx) {
    const res = wosImg.res;
    offW.width = offW.height = res;
    const w = offW.getContext('2d');
    const im = w.createImageData(res, res);
    for (let i = 0; i < res * res; i++) {
      const v = wosImg.img[i];
      if (v !== v) continue;
      const c = colour(v);
      im.data[i * 4] = c[0]; im.data[i * 4 + 1] = c[1]; im.data[i * 4 + 2] = c[2]; im.data[i * 4 + 3] = 255;
    }
    w.putImageData(im, 0, 0);
    ctx.drawImage(offW, 0, 0, view.width, view.height);
    const fvCold = cold;
    cold = (x, y) => {
      const v = wosImg.img[Math.min(res - 1, Math.floor(y * res)) * res + Math.min(res - 1, Math.floor(x * res))];
      return v === v ? v <= -0.5 : fvCold(x, y);
    };
  }
  // hatch the freezing zone
  const m = document.createElement('canvas');
  const mres = 140; m.width = m.height = mres;
  const mc = m.getContext('2d');
  mc.fillStyle = '#000';
  for (let j = 0; j < mres; j++) for (let i = 0; i < mres; i++) if (cold((i + 0.5) / mres, (j + 0.5) / mres)) mc.fillRect(i, j, 1, 1);
  const big = document.createElement('canvas'); big.width = view.width; big.height = view.height;
  const bc = big.getContext('2d');
  bc.imageSmoothingEnabled = false;
  bc.drawImage(m, 0, 0, view.width, view.height);
  bc.globalCompositeOperation = 'source-in';
  bc.fillStyle = bc.createPattern(hatch, 'repeat');
  bc.fillRect(0, 0, view.width, view.height);
  ctx.drawImage(big, 0, 0);
  contour(T, nx, ny, 0, '#0d1f5c', []);
  contour(T, nx, ny, 8, '#1d1d1b', [5, 4]);
}

// Marching squares isoline on the FV grid (cell centres).
function contour(T, nx, ny, level, colourStr, dash) {
  const sx = view.width / nx, sy = view.height / ny;
  ctx.save(); ctx.strokeStyle = colourStr; ctx.lineWidth = 1.5; ctx.setLineDash(dash);
  ctx.beginPath();
  const P = (i, j) => [(i + 0.5) * sx, (j + 0.5) * sy];
  const lerp = (a, b, va, vb) => { const f = (level - va) / (vb - va); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = [T[j * nx + i], T[j * nx + i + 1], T[(j + 1) * nx + i + 1], T[(j + 1) * nx + i]];
    const p = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
    const pts = [];
    for (let k = 0; k < 4; k++) {
      const a = v[k], b = v[(k + 1) % 4];
      if ((a < level) !== (b < level)) pts.push(lerp(p[k], p[(k + 1) % 4], a, b));
    }
    for (let k = 0; k + 1 < pts.length; k += 2) { ctx.moveTo(...pts[k]); ctx.lineTo(...pts[k + 1]); }
  }
  ctx.stroke(); ctx.restore();
}

function draw() {
  const s = S();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, view.width, view.height);
  if (result && !dragging) drawField();
  // packs
  scene.packs.forEach((p, i) => {
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#1d1d1b';
    ctx.setLineDash(packsOn[i] ? [] : [4, 4]);
    if (!result || dragging) { ctx.fillStyle = packsOn[i] ? '#dfe9f5' : '#ffffff'; ctx.fillRect(p.x * s, p.y * s, p.w * s, p.h * s); }
    ctx.strokeRect(p.x * s + 1, p.y * s + 1, p.w * s - 2, p.h * s - 2);
    ctx.setLineDash([]);
    ctx.font = '600 12px system-ui, sans-serif';
    const label = `Pack ${i + 1}` + (packsOn[i] ? '' : ' (tidak dipakai)');
    if (p.w >= p.h) tag(label, p.x * s + 6, p.y * s + 16, 'left');
    else { ctx.save(); ctx.translate(p.x * s + 16, p.y * s + 8); ctx.rotate(Math.PI / 2); tag(label, 0, 0, 'left'); ctx.restore(); }
  });
  // vials
  for (const v of scene.vials) {
    ctx.beginPath(); ctx.arc(v.x * s, v.y * s, v.r * s, 0, Math.PI * 2);
    if (!result || dragging) { ctx.fillStyle = '#fff'; ctx.fill(); }
    ctx.lineWidth = v.id === selected ? 3.5 : 2;
    ctx.strokeStyle = '#1d1d1b'; ctx.stroke();
    ctx.font = '600 11px system-ui, sans-serif';
    tag(v.label, v.x * s, v.y * s + v.r * s + 14, 'center');
  }
  if (probe) {
    ctx.beginPath(); ctx.arc(probe.x * s, probe.y * s, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#1d1d1b'; ctx.fill();
  }
  if (result) $('timeLabel').textContent = `Jam ke-${fmt(result.frames[frameIdx].t)}`;
  drawChart();
}

// ---------- results ----------
function renderResults() {
  const st = result.stats;
  const lives = st.map((v) => v.coldLifeH).filter((x) => x !== null);
  const frozen = st.filter((v) => v.freezeRisk);
  let txt;
  if (!st.length) txt = 'Belum ada vial di carrier.';
  else if (lives.length < st.length) txt = `Selama ${fmt(result.simHours, 0)} jam simulasi, ada vial yang tetap di bawah 10 °C.`;
  else txt = `Vial pertama melewati 10 °C setelah <strong>${fmt(Math.min(...lives))} jam</strong>.`;
  if (frozen.length) txt += ` <span class="bad">${frozen.length} dari ${st.length} vial sempat membeku (≤ −0,5 °C).</span>`;
  else if (st.length) txt += ' <span class="good">Tidak ada vial yang turun ke −0,5 °C.</span>';
  $('summary').innerHTML = txt;
  $('vialRows').innerHTML = st.map((v) => `<tr data-id="${v.id}" class="${v.id === selected ? 'sel' : ''}">
    <td>${v.label}</td><td>${fmt(v.minT)} °C</td><td>${fmt(v.hoursBelow0)} jam</td>
    <td>${v.coldLifeH === null ? 'belum' : fmt(v.coldLifeH) + ' jam'}</td>
    <td>${v.freezeRisk ? '<span class="bad">Berisiko beku</span>' : '<span class="good">Aman dari beku</span>'}</td></tr>`).join('');
  for (const tr of $('vialRows').querySelectorAll('tr')) tr.onclick = () => { selected = tr.dataset.id; $('delVial').disabled = false; renderResults(); draw(); };
}

const LINE = ['#1d1d1b', '#b8321f', '#2f5fb3', '#3c6e2f', '#7a4a9a', '#a36a00', '#00727a', '#8a8a00'];
function drawChart() {
  const W = chart.width, H = chart.height, L = 40, R = 10, T0 = 10, B = 26;
  cctx.fillStyle = '#fff'; cctx.fillRect(0, 0, W, H);
  if (!result || !result.series.t.length) return;
  const t = result.series.t, tmax = Math.max(1, t[t.length - 1]);
  let lo = -5, hi = 15;
  for (const s of result.series.T) for (const v of s) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  lo = Math.floor(lo / 5) * 5; hi = Math.ceil(Math.min(hi, 45) / 5) * 5;
  const X = (h) => L + (h / tmax) * (W - L - R);
  const Y = (v) => T0 + (1 - (v - lo) / (hi - lo)) * (H - T0 - B);
  cctx.fillStyle = '#e8f2d6'; cctx.fillRect(L, Y(8), W - L - R, Y(2) - Y(8));
  cctx.strokeStyle = '#1d1d1b'; cctx.lineWidth = 1; cctx.font = '11px system-ui, sans-serif'; cctx.fillStyle = '#1d1d1b';
  cctx.beginPath(); cctx.moveTo(L, T0); cctx.lineTo(L, H - B); cctx.lineTo(W - R, H - B); cctx.stroke();
  for (let v = lo; v <= hi; v += 5) { cctx.fillText(String(v), 8, Y(v) + 4); }
  const stepH = tmax > 48 ? 12 : tmax > 12 ? 6 : 1;
  for (let h = 0; h <= tmax; h += stepH) cctx.fillText(String(h), X(h) - 4, H - 8);
  cctx.fillText('jam', W - R - 24, H - B - 4);
  const hline = (v, col, dash) => { cctx.save(); cctx.strokeStyle = col; cctx.setLineDash(dash); cctx.beginPath(); cctx.moveTo(L, Y(v)); cctx.lineTo(W - R, Y(v)); cctx.stroke(); cctx.restore(); };
  hline(0, '#2f5fb3', []); hline(10, '#b8321f', [4, 3]);
  result.series.T.forEach((s, vi) => {
    const id = result.stats[vi].id;
    cctx.strokeStyle = LINE[vi % LINE.length]; cctx.lineWidth = id === selected ? 3 : 1.5;
    cctx.beginPath();
    s.forEach((v, i) => (i ? cctx.lineTo(X(t[i]), Y(v)) : cctx.moveTo(X(t[i]), Y(v))));
    cctx.stroke();
    cctx.fillStyle = LINE[vi % LINE.length];
    cctx.fillText(result.stats[vi].label, L + 6 + vi * 70, T0 + 12);
  });
  const now = result.frames[frameIdx].t;
  cctx.strokeStyle = '#1d1d1b'; cctx.setLineDash([2, 2]);
  cctx.beginPath(); cctx.moveTo(X(now), T0); cctx.lineTo(X(now), H - B); cctx.stroke(); cctx.setLineDash([]);
}

// ---------- interaction ----------
let dragging = null;
function toScene(e) {
  const r = view.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * scene.W, ((e.clientY - r.top) / r.height) * scene.D];
}
view.addEventListener('pointerdown', (e) => {
  const [x, y] = toScene(e);
  const v = scene.vials.find((v) => Math.hypot(v.x - x, v.y - y) <= v.r * 1.3);
  if (v) {
    selected = v.id; $('delVial').disabled = false;
    dragging = { kind: 'vial', obj: v, dx: v.x - x, dy: v.y - y, start: [v.x, v.y] };
  } else {
    const p = scene.packs.find((p) => insideRect(x, y, p));
    if (p) dragging = { kind: 'pack', obj: p, dx: p.x - x, dy: p.y - y, start: [p.x, p.y] };
    else if (result) {
      wosWorker.postMessage({ type: 'probe', scene: result.scene, frame: result.frames[frameIdx].T, nx: result.nx, ny: result.ny, dx: result.dx, x, y, walks: 4000, seed: 9 });
    }
  }
  if (dragging) { view.setPointerCapture(e.pointerId); view.style.cursor = 'grabbing'; }
  if (result) renderResults();
  draw();
});
view.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const [x, y] = toScene(e);
  const o = dragging.obj, snap = (v) => Math.round(v / 0.005) * 0.005;
  if (dragging.kind === 'vial') {
    o.x = Math.min(scene.W - o.r, Math.max(o.r, snap(x + dragging.dx)));
    o.y = Math.min(scene.D - o.r, Math.max(o.r, snap(y + dragging.dy)));
  } else {
    o.x = Math.min(scene.W - o.w, Math.max(0, snap(x + dragging.dx)));
    o.y = Math.min(scene.D - o.h, Math.max(0, snap(y + dragging.dy)));
  }
  draw();
});
function endDrag() {
  if (!dragging) return;
  const o = dragging.obj;
  const moved = o.x !== dragging.start[0] || o.y !== dragging.start[1];
  if (validateScene(simScene()).length || packOverlap()) { o.x = dragging.start[0]; o.y = dragging.start[1]; }
  dragging = null; view.style.cursor = 'grab';
  draw();
  if (moved) requestSim();
}
view.addEventListener('pointerup', endDrag);
view.addEventListener('pointercancel', endDrag);

function packOverlap() {
  const ps = scene.packs.filter((_, i) => packsOn[i]);
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j];
    if (a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9) return true;
  }
  return false;
}

// ---------- controls ----------
function fillPackControls() {
  const opts = Object.entries(PACK_STATES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('allPacks').innerHTML = opts;
  $('allPacks').value = scene.packs[0].state;
  $('packList').innerHTML = scene.packs.map((p, i) => `
    <label class="check"><input type="checkbox" data-on="${i}" ${packsOn[i] ? 'checked' : ''}> Pack ${i + 1}</label>
    <select data-st="${i}" aria-label="Kondisi pack ${i + 1}">${opts}</select>`).join('');
  scene.packs.forEach((p, i) => { $('packList').querySelector(`[data-st="${i}"]`).value = p.state; });
  for (const el of $('packList').querySelectorAll('[data-on]')) el.onchange = () => { packsOn[+el.dataset.on] = el.checked; if (packOverlap()) { packsOn[+el.dataset.on] = false; el.checked = false; } draw(); requestSim(); };
  for (const el of $('packList').querySelectorAll('[data-st]')) el.onchange = () => { scene.packs[+el.dataset.st].state = el.value; requestSim(); };
}
$('allPacks').onchange = () => { for (const p of scene.packs) p.state = $('allPacks').value; fillPackControls(); requestSim(); };
$('ambient').onchange = () => { scene.ambient = +$('ambient').value; requestSim(); };
$('vialStart').onchange = () => { for (const v of scene.vials) v.T0 = +$('vialStart').value; scene.airStart = +$('vialStart').value; requestSim(); };
$('fine').onchange = requestSim;
$('wos').onchange = () => { if (!$('wos').checked) { wosWorker.postMessage({ type: 'stop' }); wosImg = null; $('wosInfo').hidden = true; } kickWos(); draw(); };
$('addVial').onclick = () => {
  const r = 0.012;
  for (let rad = 0; rad < 0.1; rad += 0.005) {
    for (let a = 0; a < 16; a++) {
      const x = scene.W / 2 + rad * Math.cos((a / 16) * 2 * Math.PI), y = scene.D / 2 + rad * Math.sin((a / 16) * 2 * Math.PI);
      const v = { id: 'v' + (++vialCounter), x: Math.round(x / 0.005) * 0.005, y: Math.round(y / 0.005) * 0.005, r, T0: +$('vialStart').value, label: `Vial ${vialCounter}` };
      scene.vials.push(v);
      if (!validateScene(simScene()).length) { selected = v.id; $('delVial').disabled = false; draw(); requestSim(); return; }
      scene.vials.pop(); vialCounter--;
    }
  }
};
$('delVial').onclick = () => {
  scene.vials = scene.vials.filter((v) => v.id !== selected);
  selected = null; $('delVial').disabled = true; draw(); requestSim();
};
$('reset').onclick = () => {
  scene = defaultScene($('allPacks').value);
  scene.ambient = +$('ambient').value;
  for (const v of scene.vials) v.T0 = +$('vialStart').value;
  scene.airStart = +$('vialStart').value;
  packsOn = scene.packs.map(() => true); vialCounter = 2; selected = null;
  fillPackControls(); draw(); requestSim();
};
$('time').oninput = () => { frameIdx = +$('time').value; probe = null; $('probe').textContent = ''; draw(); kickWos(); };
let playTimer = null;
$('play').onclick = () => {
  if (playTimer) { clearInterval(playTimer); playTimer = null; $('play').textContent = 'Putar'; kickWos(); return; }
  if (!result) return;
  if (frameIdx >= result.frames.length - 1) frameIdx = 0;
  $('play').textContent = 'Jeda';
  wosWorker.postMessage({ type: 'stop' });
  playTimer = setInterval(() => {
    frameIdx++;
    if (frameIdx >= result.frames.length - 1) { frameIdx = result.frames.length - 1; clearInterval(playTimer); playTimer = null; $('play').textContent = 'Putar'; kickWos(); }
    $('time').value = String(frameIdx); draw();
  }, 90);
};

fetch(new URL('./koala.svg', import.meta.url)).then((r) => r.text()).then((t) => { $('koala').innerHTML = t; });

buildLegend();
fillPackControls();
draw();
requestSim();
