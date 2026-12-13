// Material properties per unit volume of the 2-D extruded model.
// Enthalpy reference: solid water at 0 °C has H = 0.

export const AIR = 0, PACK = 1, VIAL = 2;

export const WATER = {
  rho: 1000, // kg/m³ (pack contents counted by water volume)
  cs: 2050, // J/kgK ice
  cl: 4180, // J/kgK liquid
  L: 334000, // J/kg latent heat of fusion
  ks: 2.2, // W/mK ice
  kl: 0.57, // W/mK liquid water
};

// Still air inside a closed carrier with weak natural convection.
// k is an effective value; heat capacity is raised from the physical
// ~1.2e3 J/m³K so the explicit solver can take seconds-long steps. Air holds
// about 1 % of the energy budget (sensitivity checked in tests/fv.test.mjs).
export const AIR_PROPS = { C: 5e4, k: 0.1 };

export const GLASS = { massPerVialKg: 0.008, c: 840 };
export const VIAL_K = 0.3; // glass + water + air gap, effective

// Per-cell coefficient set for a material.
// Returns { Cs, Cl, Lat, ks, kl } in J/m³K, J/m³, W/mK.
export function packProps() {
  const w = WATER;
  return { Cs: w.rho * w.cs, Cl: w.rho * w.cl, Lat: w.rho * w.L, ks: w.ks, kl: w.kl };
}

export function airProps() {
  return { Cs: AIR_PROPS.C, Cl: AIR_PROPS.C, Lat: 0, ks: AIR_PROPS.k, kl: AIR_PROPS.k };
}

// A vial drawn as a disc of radius r over the full height H holds only
// `waterML` of water and one glass vial. Scale so total heat capacity and
// latent heat equal the real vial's.
export function vialProps(r, H, waterML) {
  const vol = Math.PI * r * r * H;
  const mw = waterML * 1e-3; // kg
  const glassC = (GLASS.massPerVialKg * GLASS.c) / vol;
  return {
    Cs: (mw * WATER.cs) / vol + glassC,
    Cl: (mw * WATER.cl) / vol + glassC,
    Lat: (mw * WATER.L) / vol,
    ks: VIAL_K,
    kl: VIAL_K,
  };
}

export function tempFromH(H, Cs, Cl, Lat) {
  if (H < 0) return H / Cs;
  if (H <= Lat) return 0;
  return (H - Lat) / Cl;
}

export function hFromT(T, Cs, Cl, Lat, liquidFraction = null) {
  if (Lat === 0) return T * Cs;
  if (T < 0) return T * Cs;
  if (T === 0 && liquidFraction !== null) return liquidFraction * Lat;
  return Lat + T * Cl;
}
