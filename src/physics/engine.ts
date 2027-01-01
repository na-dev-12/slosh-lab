/**
 * Slosh Lab — Cylindrical Fluid-Slosh Resonance Physics Engine.
 *
 * Implements the first antisymmetric Bessel J1 sloshing mode in an upright cylindrical mug
 * following:
 *  - Mayer & Krechetnikov, Physical Review E 85, 046117 (2012):
 *      omega_11^2 = (g * k + (sigma / rho) * k^3) * tanh(k * h),  k = xi_11 / R
 *  - Abramson, NASA SP-106 (1966) / Ibrahim (2005):
 *      exact (1,1) potential-flow modal participation factor Gamma_11 = 2 / (xi_11^2 - 1) ≈ 0.836835,
 *      paired with the quasi-static higher-mode residual (1 - Gamma_11) * (-R * a(t) / g) so both
 *      resonant modal gain and exact hydrostatic planar tilt y_inf = -R * a0 / g are preserved.
 *  - Sauret, Boulogne, Cappello, Dressaire & Stone, Physics of Fluids 27, 022103 (2015):
 *      viscous + liquid-foam surface damping (zeta) dramatically suppresses slosh amplitude.
 *
 * All calculations use SI units internally except displayed dimensions (mm, ml).
 */

export const GRAVITY = 9.81; // m/s^2
export const XI_11 = 1.8411837813406593; // First positive root of J1'(x) = 0 (|J1'| < 1e-15)
export const MODAL_GAMMA_11 = 2 / (XI_11 * XI_11 - 1); // Exact (1,1) Bessel modal participation factor ≈ 0.8368353
export const DURATION_S = 8;
export const WALK_LENGTH_M = 8;
export const DEFAULT_RATE_HZ = 960;
export const DEFAULT_STEPS = DURATION_S * DEFAULT_RATE_HZ;
export const DEFAULT_SEED = 300120;
export const DEFAULT_CENTER_HZ = 1.68;
export const DEFAULT_SPREAD = 0.277;
export const DEFAULT_SCALE = 0.625; // Calibrated for exact Gamma_11 = 0.836835 modal forcing
export const DEFAULT_VOLUME_ML = 300;
export const DEFAULT_GAP_MM = 10;
export const DEFAULT_FIXED_HEIGHT_MM = 118;

export const DIAMETERS_MM: number[] = Array.from({ length: 48 }, (_, i) => 60 + i);

export type FluidId = "coffee" | "water" | "espresso" | "latte";
export type GeometryMode = "equal-gap" | "fixed-height" | "equal-tilt";

/**
 * In equal-tilt mode the rim gap grows in proportion to the width, so every mug can tilt the coffee
 * surface by the same angle before it reaches the rim. gapMm is the gap of a mug this wide.
 */
export const EQUAL_TILT_REFERENCE_MM = 80;

export interface FluidPreset {
  id: FluidId;
  name: string;
  shortName: string;
  zeta: number; // Effective damping ratio (dimensionless)
  sigma: number; // Surface tension (N/m)
  rho: number; // Density (kg/m^3)
  foamCoverage: number; // Visual crema/foam intensity 0..1
  baseColorRgb: [number, number, number];
  foamColorRgb: [number, number, number];
  note: string;
}

export const FLUID_PRESETS: Record<FluidId, FluidPreset> = {
  coffee: {
    id: "coffee",
    name: "Black Coffee",
    shortName: "Coffee",
    zeta: 0.055,
    sigma: 0.05,
    rho: 1000,
    foamCoverage: 0.42,
    baseColorRgb: [0.069, 0.021, 0.012],
    foamColorRgb: [0.82, 0.52, 0.24],
    note: "Hot drip coffee (ζ = 0.055, σ = 0.050 N/m): classic Mayer & Krechetnikov (2012) slosh regime.",
  },
  water: {
    id: "water",
    name: "Water · 20 °C",
    shortName: "Water",
    zeta: 0.028,
    sigma: 0.0728,
    rho: 998,
    foamCoverage: 0.04,
    baseColorRgb: [0.06, 0.19, 0.26],
    foamColorRgb: [0.68, 0.86, 0.94],
    note: "Low-damping water (ζ = 0.028, σ = 0.0728 N/m): sharp resonant amplification and frequent spills.",
  },
  espresso: {
    id: "espresso",
    name: "Espresso + Crema",
    shortName: "Crema",
    zeta: 0.11,
    sigma: 0.045,
    rho: 1005,
    foamCoverage: 0.78,
    baseColorRgb: [0.11, 0.04, 0.015],
    foamColorRgb: [0.92, 0.62, 0.28],
    note: "Thin crema layer (ζ = 0.11): interfacial viscous dissipation cuts resonant peaks nearly in half.",
  },
  latte: {
    id: "latte",
    name: "Latte · 5 mm Foam",
    shortName: "Latte",
    zeta: 0.18,
    sigma: 0.042,
    rho: 1020,
    foamCoverage: 1.0,
    baseColorRgb: [0.62, 0.46, 0.32],
    foamColorRgb: [0.97, 0.94, 0.88],
    note: "Silky microfoam layer (ζ = 0.18): demonstrates Sauret et al. (2015) foam damping—slosh collapses dramatically.",
  },
};

export interface MugPreset {
  label: string;
  diameterMm: number;
  note: string;
}

export const MUG_PRESETS: MugPreset[] = [
  { label: "Tall Narrow", diameterMm: 60, note: "60 mm · high natural frequency (3.94 Hz), detuned above core stride harmonic" },
  { label: "Travel Tumbler", diameterMm: 68, note: "68 mm · slim insulated cylinder (3.70 Hz)" },
  { label: "Diner Mug", diameterMm: 75, note: "75 mm · classic thick-walled ceramic (3.51 Hz)" },
  { label: "11oz Office Mug", diameterMm: 80, note: "80 mm · everyday standard mug (3.39 Hz)" },
  { label: "Wide Ceramic", diameterMm: 90, note: "90 mm · squarely inside 2× stride harmonic band (3.14 Hz)" },
  { label: "Café Bowl", diameterMm: 104, note: "104 mm · wide shallow geometry (2.74 Hz)" },
];

export interface SimulationConfig {
  gapMm: number;
  volumeMl: number;
  geometryMode: GeometryMode;
  fixedHeightMm: number;
  fluidId: FluidId;
  includeCapillary: boolean;
  pacePct: number;
  strengthPct: number;
  seed: number;
}

export const DEFAULT_CONFIG: SimulationConfig = {
  gapMm: DEFAULT_GAP_MM,
  volumeMl: DEFAULT_VOLUME_ML,
  geometryMode: "equal-gap",
  fixedHeightMm: DEFAULT_FIXED_HEIGHT_MM,
  fluidId: "coffee",
  includeCapillary: true,
  pacePct: 100,
  strengthPct: 100,
  seed: DEFAULT_SEED,
};

export interface MugPhysics {
  width: number; // inner diameter mm
  r: number; // inner radius mm
  h: number; // fill depth mm
  gap: number; // effective vertical rim clearance mm (0 when overflowing at rest)
  insideHeightMm: number; // actual cylinder inside height mm
  overflowsAtRest: boolean;
  capacityMl: number;
  w2: number; // omega_11^2 (rad/s)^2
  hz: number; // natural frequency Hz
  hzGravityOnly: number;
  hzWithCapillary: number;
  bondNumber: number;
  zeta: number;
}

export interface SyntheticWalk {
  id: number;
  cadence: number; // steps/s (Hz)
  intensity: number; // [-1, 1]
  ramp: number; // acceleration ramp duration s
  path: Float64Array; // smooth forward path (m)
  hand: Float64Array; // forward hand oscillation relative to path (m)
  sway: Float64Array; // lateral hand oscillation (m)
}

export interface WalkResponse {
  x: Float64Array | null; // forward axial wall rise (mm)
  z: Float64Array | null; // lateral wall rise (mm)
  peak: number; // unconstrained max wall rise around rim (mm)
  first: number | null; // first rim-crossing time (s), or null if clear
  maxAt: number; // time of peak rise (s)
}

export interface WidthSweepRow extends MugPhysics {
  list: WalkResponse[];
  count: number;
  spillPct: number;
}

// ── Exact Bessel J0, J1, and J1' Evaluators (Convergent Power Series) ────────

export function besselJ0(x: number): number {
  let sum = 1.0;
  let term = 1.0;
  const x2 = (x * x) / 4;
  for (let k = 1; k <= 26; k++) {
    term = (-term * x2) / (k * k);
    sum += term;
    if (Math.abs(term) < 1e-16) break;
  }
  return sum;
}

export function besselJ1(x: number): number {
  let sum = x / 2;
  let term = x / 2;
  const x2 = (x * x) / 4;
  for (let k = 1; k <= 26; k++) {
    term = (-term * x2) / (k * (k + 1));
    sum += term;
    if (Math.abs(term) < 1e-16) break;
  }
  return sum;
}

/** First derivative of J1(x): J1'(x) = J0(x) - J1(x) / x. Root at XI_11 = 1.8411837813406593. */
export function besselJ1Prime(x: number): number {
  if (Math.abs(x) < 1e-12) return 0.5;
  return besselJ0(x) - besselJ1(x) / x;
}

const J1_AT_XI = besselJ1(XI_11);
export function radialSloshProfile(u: number): number {
  return besselJ1(XI_11 * u) / J1_AT_XI;
}

/** Harmonic oscillator magnitude transfer function |H(f)| for a damped linear mode. */
export function harmonicAmplification(freqHz: number, naturalHz: number, zeta: number): number {
  const ratio = freqHz / Math.max(1e-6, naturalHz);
  const real = 1 - ratio * ratio;
  const imag = 2 * zeta * ratio;
  return 1 / Math.sqrt(real * real + imag * imag);
}

/** Compute exact cylindrical mug geometry and first-mode sloshing frequency. */
export function computeMugPhysics(widthMm: number, cfg: SimulationConfig = DEFAULT_CONFIG): MugPhysics {
  const fluid = FLUID_PRESETS[cfg.fluidId];
  const r = widthMm / 2; // mm
  const volumeMm3 = cfg.volumeMl * 1000;
  const h = volumeMm3 / (Math.PI * r * r); // fill depth in mm
  const rM = r / 1000;
  const hM = h / 1000;
  const kM = XI_11 / rM; // rad/m

  const tanhKh = Math.tanh(kM * hM);
  const w2Gravity = GRAVITY * kM * tanhKh;
  const w2Capillary = (GRAVITY * kM + (fluid.sigma / fluid.rho) * kM * kM * kM) * tanhKh;
  const w2 = cfg.includeCapillary ? w2Capillary : w2Gravity;

  const hzGravityOnly = Math.sqrt(w2Gravity) / (2 * Math.PI);
  const hzWithCapillary = Math.sqrt(w2Capillary) / (2 * Math.PI);
  const hz = Math.sqrt(w2) / (2 * Math.PI);
  const bondNumber = (fluid.rho * GRAVITY * rM * rM) / fluid.sigma;

  const overflowsAtRest = cfg.geometryMode === "fixed-height" && h >= cfg.fixedHeightMm;
  const tiltGap = (cfg.gapMm * widthMm) / EQUAL_TILT_REFERENCE_MM;
  const openGap = cfg.geometryMode === "equal-tilt" ? tiltGap : cfg.gapMm;
  const insideHeightMm = cfg.geometryMode === "fixed-height" ? cfg.fixedHeightMm : h + openGap;
  const gap = cfg.geometryMode === "fixed-height" ? Math.max(0, cfg.fixedHeightMm - h) : openGap;
  const capacityMl = (insideHeightMm * Math.PI * r * r) / 1000;

  return {
    width: widthMm,
    r,
    h,
    gap,
    insideHeightMm,
    overflowsAtRest,
    capacityMl,
    w2,
    hz,
    hzGravityOnly,
    hzWithCapillary,
    bondNumber,
    zeta: fluid.zeta,
  };
}

/**
 * Generate 120 deterministic synthetic 8-meter / 8-second coffee-carrying walks.
 */
export function makeWalks(
  seed: number = DEFAULT_SEED,
  centerHz: number = DEFAULT_CENTER_HZ,
  paceFactor: number = 1,
  rateHz: number = DEFAULT_RATE_HZ,
): SyntheticWalk[] {
  const nSteps = DURATION_S * rateHz;
  let state = seed >>> 0;
  function u(): number {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  }
  const tau = 2 * Math.PI;
  const normal = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(tau * u());

  const batch: SyntheticWalk[] = Array.from({ length: 120 }, (_, i) => {
    const cadence = paceFactor * Math.min(2.15, Math.max(1.35, centerHz + 0.168 * normal()));
    const intensity = 2 * u() - 1;
    const phi = tau * u();
    const psi = tau * u();
    const drift = tau * u();
    const ramp = 1.12 + 0.36 * u();
    const speed = WALK_LENGTH_M / (DURATION_S - ramp);
    const path = new Float64Array(nSteps + 1);
    const hand = new Float64Array(nSteps + 1);
    const sway = new Float64Array(nSteps + 1);
    const ripple = Array.from({ length: 9 }, () => [tau * (1.1 + 3.9 * u()), tau * u()] as const);
    const offset = (t: number) => speed * 0.5 * (t - (ramp / Math.PI) * Math.sin((Math.PI * t) / ramp));

    for (let j = 0; j <= nSteps; j++) {
      const t = j / rateHz;
      const edge = Math.min(t, DURATION_S - t);
      const env = edge < ramp ? 0.5 - 0.5 * Math.cos((Math.PI * edge) / ramp) : 1;
      path[j] = t < ramp ? offset(t) : t > DURATION_S - ramp ? WALK_LENGTH_M - offset(DURATION_S - t) : speed * (t - ramp / 2);
      const phase = tau * cadence * t + phi + 0.19 * Math.sin(2.1 * t + drift) + 0.1 * Math.sin(3.57 * t + psi);
      let noise = 0;
      for (const [w, p] of ripple) noise += Math.sin(w * t + p) / (w * w);
      hand[j] = env * (0.0055 * Math.sin(phase) + 0.00085 * Math.sin(2 * phase + psi) + 0.055 * noise);
      sway[j] =
        env *
        (0.014 * Math.sin(phase * 0.5 + psi) +
          0.0015 * Math.cos(phase + drift) +
          0.00023 * Math.cos(2 * phase + phi) +
          0.012 * noise);
    }
    return { id: i + 1, cadence, intensity, ramp, path, hand, sway };
  });

  // Lead with a clear contrasting example without altering ensemble statistics.
  [batch[0], batch[102]] = [batch[102], batch[0]];
  return batch.map((w, idx) => ({ ...w, id: idx + 1 }));
}

/** Compute exact ensemble cadence percentiles (p10, median, p90, min, max) directly from generated walks. */
export function summarizeWalkCadences(walks: SyntheticWalk[]) {
  const sorted = walks.map((w) => w.cadence).sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];
  return {
    min: sorted[0] ?? 1.35,
    p10: at(0.1),
    median: at(0.5),
    p90: at(0.9),
    max: sorted[sorted.length - 1] ?? 2.15,
  };
}

/**
 * Solve the coupled orthogonal (1,1) Bessel slosh oscillators with exact cylindrical
 * modal participation factor Gamma_11 = 2 / (xi_11^2 - 1) plus quasi-static higher-mode
 * planar tilt residual (1 - Gamma_11) * (-R * a(t) / g):
 *   y_11'' + 2*zeta*omega*y_11' + omega^2*y_11 = -Gamma_11 * omega^2 * (R / g) * a(t)
 *   y_wall(t) = y_11(t) + (1 - Gamma_11) * (-R / g) * a(t)
 */
export function solveWalkResponse(
  mug: MugPhysics,
  walk: SyntheticWalk,
  strengthFactor: number = 1,
  saveTrace: boolean = true,
  rateHz: number = DEFAULT_RATE_HZ,
): WalkResponse {
  const nSteps = walk.path.length - 1;
  const omega = Math.sqrt(mug.w2);
  const d = (mug.zeta * omega) / rateHz;
  const a = (2 - mug.w2 / (rateHz * rateHz)) / (1 + d);
  const b = (d - 1) / (1 + d);
  const c = (-MODAL_GAMMA_11 * mug.r * mug.w2) / (GRAVITY * (1 + d));
  const qsCoeff = (-(1 - MODAL_GAMMA_11) * mug.r * rateHz * rateHz) / GRAVITY;
  const gain = DEFAULT_SCALE * Math.exp(DEFAULT_SPREAD * walk.intensity) * strengthFactor;
  const gap = mug.gap;
  const gap2 = gap * gap;

  const { path, hand, sway } = walk;
  const x = saveTrace ? new Float64Array(nSteps + 1) : null;
  const z = saveTrace ? new Float64Array(nSteps + 1) : null;

  let first: number | null = mug.overflowsAtRest ? 0 : null;
  let peak2 = 0;
  let maxAt = 0;
  let q = 0,
    r = 0,
    u = 0,
    v = 0,
    e = 0,
    f = 0;
  let prevTotalX = 0;
  let prevTotalZ = 0;

  for (let j = 1; j <= nSteps; j++) {
    let B: number;
    let U: number;
    let S: number;
    let d2Path: number;
    let d2Hand: number;
    let d2Sway: number;
    let d2PathQs: number;
    let d2HandQs: number;
    let d2SwayQs: number;
    if (j === 1) {
      d2Path = 2 * path[1];
      d2Hand = 2 * hand[1];
      d2Sway = 2 * sway[1];
      d2PathQs = path[2] - 2 * path[1] + path[0];
      d2HandQs = hand[2] - 2 * hand[1] + hand[0];
      d2SwayQs = sway[2] - 2 * sway[1] + sway[0];
      B = c * (1 + d) * path[1];
      U = c * (1 + d) * hand[1];
      S = c * (1 + d) * sway[1];
    } else {
      d2Path = path[j] - 2 * path[j - 1] + path[j - 2];
      d2Hand = hand[j] - 2 * hand[j - 1] + hand[j - 2];
      d2Sway = sway[j] - 2 * sway[j - 1] + sway[j - 2];
      if (j < nSteps) {
        d2PathQs = path[j + 1] - 2 * path[j] + path[j - 1];
        d2HandQs = hand[j + 1] - 2 * hand[j] + hand[j - 1];
        d2SwayQs = sway[j + 1] - 2 * sway[j] + sway[j - 1];
      } else {
        d2PathQs = d2Path;
        d2HandQs = d2Hand;
        d2SwayQs = d2Sway;
      }
      B = a * q + b * r + c * d2Path;
      U = a * u + b * v + c * d2Hand;
      S = a * e + b * f + c * d2Sway;
    }

    const xx = B + gain * U + qsCoeff * (d2PathQs + gain * d2HandQs);
    const zz = gain * S + qsCoeff * (gain * d2SwayQs);
    const rise2 = xx * xx + zz * zz;
    if (x && z) {
      x[j] = xx;
      z[j] = zz;
    }
    if (rise2 > peak2) {
      peak2 = rise2;
      maxAt = j / rateHz;
    }
    if (first === null && rise2 > gap2) {
      const prev = Math.hypot(prevTotalX, prevTotalZ);
      const curr = Math.sqrt(rise2);
      first = (j - 1 + (gap - prev) / Math.max(1e-12, curr - prev)) / rateHz;
    }
    prevTotalX = xx;
    prevTotalZ = zz;
    r = q;
    q = B;
    v = u;
    u = U;
    f = e;
    e = S;
  }

  return { x, z, peak: Math.sqrt(peak2), first, maxAt };
}

/**
 * True when a walk takes the model out of its range. The surface tilts about the middle of the mug,
 * so a rise at one wall is a drop at the other. If the rise the result rests on (the rim gap for a
 * spill, the peak otherwise) is as large as the fill depth, the low side would be at the mug floor.
 */
export function uncoversFloor(mug: MugPhysics, response: WalkResponse): boolean {
  return Math.min(response.peak, mug.gap) >= mug.h;
}

/**
 * Independent 4th-order Runge-Kutta solver for the exact (1,1) modal + quasi-static tilt system:
 *   y_11'' + 2*zeta*w*y_11' + w^2*y_11 = -Gamma_11 * w^2 * (R / g) * a(t)
 *   y_wall(t) = y_11(t) + (1 - Gamma_11) * (-R / g) * a(t)
 */
export function solveForcedOscillatorRk4(
  mug: MugPhysics,
  accelFn: (t: number) => number,
  durationS: number,
  rateHz: number = DEFAULT_RATE_HZ,
): Float64Array {
  const nSteps = Math.round(durationS * rateHz);
  const dt = 1 / rateHz;
  const omega = Math.sqrt(mug.w2);
  const twoZetaW = 2 * mug.zeta * omega;
  const w2 = mug.w2;
  const forceCoeff = (-MODAL_GAMMA_11 * w2 * mug.r) / GRAVITY;
  const qsCoeff = (-(1 - MODAL_GAMMA_11) * mug.r) / GRAVITY;

  const yOut = new Float64Array(nSteps + 1);
  let y = 0;
  let v = 0;
  yOut[0] = qsCoeff * accelFn(0);

  const deriv = (t: number, yy: number, vv: number): [number, number] => [
    vv,
    forceCoeff * accelFn(t) - twoZetaW * vv - w2 * yy,
  ];

  for (let j = 0; j < nSteps; j++) {
    const t = j * dt;
    const [k1y, k1v] = deriv(t, y, v);
    const [k2y, k2v] = deriv(t + dt / 2, y + (dt * k1y) / 2, v + (dt * k1v) / 2);
    const [k3y, k3v] = deriv(t + dt / 2, y + (dt * k2y) / 2, v + (dt * k2v) / 2);
    const [k4y, k4v] = deriv(t + dt, y + dt * k3y, v + dt * k3v);
    y += (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
    v += (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
    yOut[j + 1] = y + qsCoeff * accelFn((j + 1) * dt);
  }
  return yOut;
}

/** Run the complete 48-width × 120-walk (5,760-trial) paired ensemble sweep. */
export function runWidthSweep(walks: SyntheticWalk[], cfg: SimulationConfig = DEFAULT_CONFIG): WidthSweepRow[] {
  const strength = cfg.strengthPct / 100;
  return DIAMETERS_MM.map((width) => {
    const m = computeMugPhysics(width, cfg);
    const list = walks.map((w) => solveWalkResponse(m, w, strength, false));
    const count = list.filter((r) => r.first !== null).length;
    return {
      ...m,
      list,
      count,
      spillPct: Number(((100 * count) / walks.length).toFixed(2)),
    };
  });
}
