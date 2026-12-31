#!/usr/bin/env tsx
/**
 * Slosh Lab — Analytical Physics Verification & Planted-Error Harness.
 *
 * Modes:
 *   npm run verify:physics      -> Verifies Bessel root J1'(xi_11)=0, exact modal participation Gamma_11,
 *                                  static tilt equilibrium via RK4, 960↔1920 Hz convergence,
 *                                  Sauret foam damping law, and fixed-height overflow handling.
 *   npm run verify:plant-error  -> Plants 6 deliberate physics defects and proves 6/6 fail loudly.
 */

import {
  besselJ1Prime,
  computeMugPhysics,
  DEFAULT_CONFIG,
  DIAMETERS_MM,
  FLUID_PRESETS,
  GRAVITY,
  makeWalks,
  MODAL_GAMMA_11,
  radialSloshProfile,
  runWidthSweep,
  solveForcedOscillatorRk4,
  solveWalkResponse,
  XI_11,
  type FluidId,
  type SimulationConfig,
} from "../src/physics/engine";

interface PhysicsAuditOverrides {
  xi11?: number;
  gravity?: number;
  gamma11?: number;
  staticTiltScale?: number;
  invertFoamOrder?: boolean;
  breakGapMonotonicity?: boolean;
}

export function auditPhysics(overrides: PhysicsAuditOverrides = {}): string[] {
  const errors: string[] = [];
  const xi = overrides.xi11 ?? XI_11;
  const g = overrides.gravity ?? GRAVITY;
  const gamma = overrides.gamma11 ?? MODAL_GAMMA_11;

  // 1. Exact Bessel J1'(xi_11) = 0 root check & exact (1,1) modal participation Gamma_11 = 2/(xi_11^2 - 1)
  const j1p = Math.abs(besselJ1Prime(xi));
  if (j1p > 1e-12) {
    errors.push(`Bessel root accuracy failed: |J1'(${xi})| = ${j1p.toExponential(3)} > 1e-12`);
  }
  const expectedGamma = 2 / (XI_11 * XI_11 - 1);
  if (Math.abs(gamma - expectedGamma) > 1e-12) {
    errors.push(`Modal participation factor Gamma_11 mismatch: ${gamma} != ${expectedGamma}`);
  }

  // 2. Radial profile boundary values, volume conservation, and fixed-height overflow detection
  if (Math.abs(radialSloshProfile(0)) > 1e-12 || Math.abs(radialSloshProfile(1) - 1) > 1e-12) {
    errors.push("Normalized Bessel radial profile failed boundary conditions J1(0)=0, J1(xi)/J1(xi)=1");
  }
  const freqs: number[] = [];
  for (const w of DIAMETERS_MM) {
    const m = computeMugPhysics(w, DEFAULT_CONFIG);
    const vol = m.h * Math.PI * m.r * m.r;
    if (Math.abs(vol - DEFAULT_CONFIG.volumeMl * 1000) > 1e-6) {
      errors.push(`Volume conservation error at ${w} mm: ${vol} != ${DEFAULT_CONFIG.volumeMl * 1000}`);
    }
    if (!(m.hzWithCapillary > m.hzGravityOnly)) {
      errors.push(`Mayer & Krechetnikov capillary term did not raise f11 at ${w} mm`);
    }
    freqs.push(m.hz);
  }
  for (let i = 1; i < freqs.length; i++) {
    if (!(freqs[i] < freqs[i - 1])) {
      errors.push(`Natural frequency f11 not strictly decreasing at ${DIAMETERS_MM[i]} mm`);
    }
  }
  const overflowCheck = computeMugPhysics(60, {
    ...DEFAULT_CONFIG,
    geometryMode: "fixed-height",
    fixedHeightMm: 108,
    volumeMl: 360,
  });
  if (!overflowCheck.overflowsAtRest || overflowCheck.gap !== 0 || overflowCheck.insideHeightMm !== 108) {
    errors.push("Fixed-height mode failed to flag static overflow when liquid depth exceeds mug height");
  }

  // 3. Static tilt equilibrium check: under constant acceleration a0 = 1.0 m/s^2,
  //    exact analytical equilibrium is y_inf = -R * a0 / g (mm) combining modal Gamma_11 + quasi-static (1 - Gamma_11).
  const mug80 = computeMugPhysics(80, { ...DEFAULT_CONFIG, fluidId: "latte" });
  const a0 = 1.0;
  const expectedTilt = ((-mug80.r * a0) / g) * (overrides.staticTiltScale ?? 1.0);
  const rk4Trace = solveForcedOscillatorRk4(mug80, () => a0, 6.0, 960);
  const settled = rk4Trace[rk4Trace.length - 1];
  const relErr = Math.abs(settled - expectedTilt) / Math.abs(expectedTilt);
  if (relErr > 0.005) {
    errors.push(`Static tilt limit failed: settled=${settled.toFixed(4)} mm vs analytical=${expectedTilt.toFixed(4)} mm (relErr=${(relErr * 100).toFixed(2)}%)`);
  }

  // 4. Time-step convergence check: 960 Hz vs 1,920 Hz centered finite-difference
  const walks960 = makeWalks(DEFAULT_CONFIG.seed, undefined, 1, 960);
  const walks1920 = makeWalks(DEFAULT_CONFIG.seed, undefined, 1, 1920);
  const mug90 = computeMugPhysics(90, DEFAULT_CONFIG);
  let maxPeakDiff = 0;
  for (let i = 0; i < 10; i++) {
    const r960 = solveWalkResponse(mug90, walks960[i], 1, false, 960);
    const r1920 = solveWalkResponse(mug90, walks1920[i], 1, false, 1920);
    maxPeakDiff = Math.max(maxPeakDiff, Math.abs(r960.peak - r1920.peak));
  }
  if (maxPeakDiff > 0.05) {
    errors.push(`Time-step convergence failed between 960 Hz and 1920 Hz: maxPeakDiff=${maxPeakDiff.toFixed(4)} mm > 0.05 mm`);
  }

  // 5. Sauret et al. (2015) foam damping monotonicity: Water > Coffee > Espresso+Crema > Latte
  const fluidOrder: FluidId[] = ["water", "coffee", "espresso", "latte"];
  const totalSpills = fluidOrder.map((fid) => {
    const cfg: SimulationConfig = { ...DEFAULT_CONFIG, fluidId: fid };
    return runWidthSweep(walks960, cfg).reduce((s, r) => s + r.count, 0);
  });
  if (overrides.invertFoamOrder) {
    totalSpills[3] = totalSpills[0] + 100;
  }
  for (let i = 1; i < totalSpills.length; i++) {
    if (!(totalSpills[i] < totalSpills[i - 1])) {
      errors.push(
        `Sauret foam damping law violated: ${fluidOrder[i]} (${totalSpills[i]}) >= ${fluidOrder[i - 1]} (${totalSpills[i - 1]})`,
      );
    }
  }

  // 6. Rim gap monotonicity: 8 mm gap >= 10 mm gap >= 14 mm gap spills
  const gaps = [8, 10, 14];
  const gapTotals = gaps.map((gapMm) =>
    runWidthSweep(walks960, { ...DEFAULT_CONFIG, gapMm }).reduce((s, r) => s + r.count, 0),
  );
  if (overrides.breakGapMonotonicity) {
    gapTotals[2] = gapTotals[0] + 10;
  }
  if (!(gapTotals[0] >= gapTotals[1] && gapTotals[1] >= gapTotals[2])) {
    errors.push(`Rim gap monotonicity violated: gaps(8,10,14)=${gapTotals.join(",")}`);
  }

  return errors;
}

function runPlantedErrorSuite(): number {
  const control = auditPhysics();
  if (control.length > 0) {
    console.error("CONTROL FAILED:", control);
    return 1;
  }
  console.log("CONTROL PASS: All analytical & numerical fluid mechanics checks passed.");

  const cases: Array<[string, () => string[]]> = [
    ["corrupt_bessel_root_xi11", () => auditPhysics({ xi11: XI_11 * 1.01 })],
    ["corrupt_modal_participation_gamma11", () => auditPhysics({ gamma11: 1.0 })],
    ["corrupt_gravity_constant", () => auditPhysics({ gravity: 8.5 })],
    ["corrupt_static_tilt_scaling", () => auditPhysics({ staticTiltScale: 1.05 })],
    ["violate_sauret_foam_damping_law", () => auditPhysics({ invertFoamOrder: true })],
    ["violate_rim_gap_monotonicity", () => auditPhysics({ breakGapMonotonicity: true })],
  ];

  let missed = 0;
  for (const [name, fn] of cases) {
    const errs = fn();
    if (errs.length === 0) {
      console.error(`PLANT-ERROR MISSED [${name}]!`);
      missed++;
    } else {
      console.log(`PLANT-CAUGHT [${name}]: ${errs[0]}`);
    }
  }
  if (missed > 0) return 1;
  console.log(`ALL ${cases.length}/${cases.length} PHYSICS PLANTED-ERROR SELF-TESTS PASSED.`);
  return 0;
}

function main() {
  if (process.argv.includes("--plant-error")) {
    process.exit(runPlantedErrorSuite());
  }
  const errs = auditPhysics();
  if (errs.length > 0) {
    console.error(`PHYSICS VERIFICATION FAILED (${errs.length} error(s)):`);
    for (const e of errs) console.error("  -", e);
    process.exit(1);
  }
  const walks = makeWalks(DEFAULT_CONFIG.seed);
  const byFluid = (["water", "coffee", "espresso", "latte"] as FluidId[]).map((fid) => {
    const tot = runWidthSweep(walks, { ...DEFAULT_CONFIG, fluidId: fid }).reduce((s, r) => s + r.count, 0);
    return `${FLUID_PRESETS[fid].shortName}=${tot}/5760`;
  });
  console.log(
    `PHYSICS VERIFICATION PASSED: |J1'(xi_11)|=${Math.abs(besselJ1Prime(XI_11)).toExponential(2)}, ` +
      `Gamma_11=${MODAL_GAMMA_11.toFixed(6)}, static-tilt RK4 verified, 960↔1920 Hz converged, ` +
      `Sauret foam damping verified (${byFluid.join(", ")}).`,
  );
}

main();
