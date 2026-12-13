# Peta Dingin: freeze-risk map for vaccine carriers

**Live:** https://naenalie.github.io/peta-dingin-vaccine-carrier/ (UI in Bahasa Indonesia)

Drag ice packs and vaccine vials around the inside of a vaccine carrier and watch, hour by hour, where the vials would sit below 0 °C. The heat flow is simulated in the browser. Ice packs melt and vials freeze with their latent heat. The air between them can be shown as a sharp, grid-free map rendered with the 2024 *Walk on Stars with Robin boundaries* Monte Carlo method.

![Carrier two hours after packing with −25 °C ice packs: the hatched area is below −0.5 °C](docs/screenshot.png)

> **Educational tool, not a medical device.** Numbers come from a 2D model that was calibrated against one published lab test series. Always follow your immunization programme's guidance and your carrier's instructions.

## Why

Freeze-sensitive vaccines (HepB, DTP-containing, HPV, PCV and others) lose potency if they freeze, and a frozen vial often looks normal. In the field the risk is highest in the hours after a carrier is packed with ice packs straight from a freezer. Lab reports describe this with tables of hours. A vaccinator who wants to know *which* slot in the carrier is risky, and *how much* conditioning helps, has nothing to play with. This project turns that lab knowledge into a picture you can rearrange.

## What it does

- Four 0.6 L packs around a 2.5 L carrier at +43 °C (the PATH test setup), each pack set independently: frozen at −25 °C, frozen at −10 °C, conditioned (some liquid), partly frozen for 2, 4 or 6 h at −30 °C, or cool water at +5 °C.
- Any number of 5 mL vials. Drag them with 5 mm snapping and the simulation reruns.
- Time slider over 72 h: temperature heatmap, hatched area at or below −0.5 °C, isolines at 0 °C and 8 °C.
- Per-vial table: lowest temperature, hours below 0 °C, hours in 2–8 °C, cold life (first time above +10 °C), and a freeze-risk flag.
- Click on the air to get a Walk-on-Stars point estimate with its standard error.

## Architecture

```mermaid
flowchart LR
  UI[index.html + web/app.js<br/>canvas, drag, table, chart] -- scene JSON --> SW[sim-worker.js]
  SW --> FV[core/fv.js<br/>enthalpy finite volume<br/>Robin walls + lid loss]
  FV --> MAT[core/materials.js<br/>water/ice H-T curve]
  FV --> PF[packFreezeField<br/>freezer pre-simulation]
  SW -- frames + vial series --> UI
  UI -- frame body temps --> WW[wos-worker.js]
  WW --> WOS[core/wos.js<br/>Walk on Stars, Robin]
  WW -- progressive image / probe --> UI
  TEST[tests + scripts/validate.mjs<br/>scripts/bench.mjs] --> FV
  TEST --> WOS
  TEST --> ST[core/steady.js<br/>SOR reference]
```

Everything is plain ES modules with no build step and no dependencies. The same `core/` files run in the browser workers and in Node for tests, validation and benchmarks.

## Research notes

### Background

PATH measured how long a standard WHO-prequalified carrier (AOV AVC-46, 2.5 L, four 0.6 L packs, +43 °C) keeps vials below +10 °C, and where vials freeze, for several ways of preparing the packs ([PATH, *Vaccine Carrier Cold Life and Vial Freezing: Laboratory Testing Report*](https://path.org/resources/vaccine-carrier-cold-life-and-vial-freezing-laboratory-testing-report)). A vial in the corner touching two frozen packs froze in 8 of 9 runs; the centre vial froze in 6 of 9. Those numbers are the ground truth here.

### Related work and how this differs

Before building, I searched GitHub, general web, Google Scholar style sources, and Indonesian, Chinese and Japanese pages for "vaccine carrier simulation", "cold box thermal simulation vaccine", "vaccine freeze heat map", "simulasi coolbox vaksin" and similar.

| Work | What it is | Difference |
|---|---|---|
| PATH lab reports (2019, freeze-preventive carrier FAQs) | Physical tests, tables of hours | No model, nothing interactive |
| Chalmers thesis (record 522509) and ORNL container studies | ANSYS/commercial CFD of one fixed design | One layout, offline, not shareable |
| FEATool showcase (2026) | MATLAB PCM container example | Needs MATLAB, no vial layout or freeze zones |
| Chinese cold-storage papers, Japanese MHLW guidance | Studies and handling guidance | Not interactive |
| Indonesian theses (UGM 2023 TEC cooler, ITS 2021 coolbox CFD) | CFD of a single cooler design | No vial-level freeze analysis, not in the browser |
| GitHub | 0 repositories for the three queries above | — |

I found no tool where you rearrange packs and vials and see the freeze zone change. That is the contribution.

### Method

1. **Transient heat, enthalpy finite volume** (`core/fv.js`). Top-view slice extruded over the inner height. Each cell stores enthalpy; temperature comes from the water/ice H–T curve, so melting and freezing need no special cases. Face conductance is the harmonic mean. Walls are Robin: an overall U in series with half a cell of conduction. Lid and floor are a volumetric loss 2U/H. Explicit time step at 0.2 of the stability limit.
2. **Partial freezing.** Packs "frozen for 2/4/6 h" are first simulated in a −30 °C freezer with a film coefficient h, giving a real ice fraction field inside the pack.
3. **Air field, Walk on Stars with Robin boundaries** (`core/wos.js`), following Miller, Sawhney, Crane & Gkioulekas, [*Walkin' Robin: Walk on Stars with Robin Boundary Conditions*](https://imaging.cs.cmu.edu/walk_on_stars_robin/index.html), SIGGRAPH 2024 (best paper), building on Sawhney & Crane, *Monte Carlo Geometry Processing* (2020). The air has tiny heat capacity, so at each saved frame it is treated as quasi-steady Laplace with the packs and vials as Dirichlet bodies and the walls as Robin. Star radius is bounded by the Robin bound R ≤ (h/c)·exp(c²/(μh)) so the reflection weight ρ = 1 − μ(r/cosθ)ln(R/r) stays non-negative; Russian roulette on ρ. When a walk sits on a Robin wall, R is clamped to ε, which is what removes the near-wall bias I first had. My own code, written from the paper.
4. **Effective properties.** Vials are 5 mL water plus 8 g glass. Air heat capacity is raised to 5×10⁴ J/m³K to keep the explicit step reasonable; a test shows halving it changes cold life by under 2 %.

### Evaluation

All numbers below are produced by `npm run validate` and `npm run bench` (Node 22) and stored in `results/`.

**Fitted parameters (two):** wall U = 0.761 W/m²K, fitted only on the −25 °C cold life. Freezer film h = 4.5 W/m²K, fitted on the three partial-freezing rows.

Cold life of the centre vial (hours until +10 °C):

| Pack preparation | PATH measured | Predicted (h = 8, set before seeing data) | With fitted h = 4.5 |
|---|---|---|---|
| Frozen −25 °C | 47.3 ± 0.9 | 47.3 (U fitted here) | 47.3 |
| Frozen −10 °C | 42.9 ± 1.2 | **44.6** (+1.7) | 44.6 |
| Partial 2 h at −30 °C | 4.5 ± 1.1 | 9.4 | 3.0 |
| Partial 4 h | 7.9 ± 1.3 | 26.7 | 11.7 |
| Partial 6 h | 25.3 ± 2.0 | 45.0 | 21.5 |
| Cool water +5 °C | 0.2 ± 0.1 | **0.3** (+0.1) | 0.3 |

The two genuine predictions (−10 °C and cool water) land within 1.7 h and 0.1 h. Partial freezing depends strongly on the unknown freezer, so I report it as a fit (RMSE 3.2 h), not a prediction.

Vial position (freeze risk), compared with PATH's observations:

| Packs | Vial | Lowest temp (°C) | Hours below 0 °C | PATH observation |
|---|---|---|---|---|
| −25 °C | Centre | −3.7 | 2.6 | froze 6/9 |
| −25 °C | Corner (touching 2 packs) | −18.8 | 4.6 | froze 8/9 |
| −10 °C | Centre | +1.6 | 0 | stayed 0–2 °C |
| −10 °C | Corner | −3.1 | 1.9 | always ≤ 0 °C |

Same ordering and same qualitative outcome in all four cases.

**Numerical checks** (`npm test`, 13 tests): Robin strip against the exact 1D solution for three Robin strengths, insulated limit, the radius bound keeps ρ ≥ 0, WoS against a 1 mm SOR grid in a carrier-shaped domain, energy conservation in a closed box, stored heat change equal to independently integrated wall and lid flux, grid convergence (5 mm vs 4 mm within 3 %), and the frozen-corner vial freezing.

**Grid convergence and speed:**

| Grid | Cells | Runtime for ~50 h | Centre cold life |
|---|---|---|---|
| 5 mm | 1600 | 1.2 s | 47.35 h |
| 4 mm | 2500 | 2.8 s | 47.29 h |
| 3 mm | 4489 | 9.0 s | 47.27 h |

| Walks per point | RMSE vs 1 mm grid | Time per point |
|---|---|---|
| 16 | 0.80 °C | 0.35 ms |
| 64 | 0.25 °C | 0.83 ms |
| 256 | 0.19 °C | 2.5 ms |
| 1024 | 0.08 °C | 7.9 ms |

About 165,000 walks per second on one Node thread.

### Limitations

- 2D slice: vials resting on the floor or stacked are not modelled.
- Wall thermal mass is ignored; only an overall U.
- Supercooling is not modelled, so a vial "at −3 °C" is counted as at risk even if it might not nucleate.
- Two parameters are fitted on the same lab series used for checking. Other carriers will need their own U.
- Runs on the CPU in web workers, so speed depends on the device. Checked in desktop Chromium at 1280 px and 500 px wide; not yet on a real phone.

## Run locally

```bash
npm test             # 13 tests
npm run validate     # writes results/validation.md
npm run bench        # writes results/bench.json
npm run serve        # http://localhost:8080
```

## License

MIT © naenalie. Lab data from PATH is cited, not redistributed. Walk on Stars with Robin boundaries is the work of Miller, Sawhney, Crane and Gkioulekas; this repository is an independent implementation.
