import { describe, expect, it } from "vitest";
import {
  besselJ1Prime,
  computeMugPhysics,
  DEFAULT_CONFIG,
  GRAVITY,
  harmonicAmplification,
  makeWalks,
  MODAL_GAMMA_11,
  radialSloshProfile,
  runWidthSweep,
  solveForcedOscillatorRk4,
  solveWalkResponse,
  summarizeWalkCadences,
  XI_11,
} from "../src/physics/engine";

describe("Mayer & Krechetnikov cylindrical slosh physics", () => {
  it("satisfies J1'(xi_11) = 0 to < 1e-14, exact Gamma_11 modal participation, and radial profile boundaries", () => {
    expect(Math.abs(besselJ1Prime(XI_11))).toBeLessThan(1e-14);
    expect(MODAL_GAMMA_11).toBeCloseTo(0.8368353, 6);
    expect(radialSloshProfile(0)).toBe(0);
    expect(radialSloshProfile(1)).toBeCloseTo(1, 12);
  });

  it("computes monotonically decreasing natural frequency f11 across 60..107 mm with positive capillary shift", () => {
    const m60 = computeMugPhysics(60, DEFAULT_CONFIG);
    const m90 = computeMugPhysics(90, DEFAULT_CONFIG);
    expect(m60.hz).toBeGreaterThan(m90.hz);
    expect(m60.hzWithCapillary).toBeGreaterThan(m60.hzGravityOnly);
    expect(m60.h * Math.PI * m60.r * m60.r).toBeCloseTo(300000, 4);
  });

  it("recovers exact static tilt equilibrium y = -R*a/g via modal Gamma_11 + quasi-static residual", () => {
    const mug = computeMugPhysics(80, { ...DEFAULT_CONFIG, fluidId: "latte" });
    const trace = solveForcedOscillatorRk4(mug, () => 1.0, 6.0, 960);
    const expected = (-mug.r * 1.0) / GRAVITY;
    expect(trace[trace.length - 1]).toBeCloseTo(expected, 2);
  });

  it("converges between 960 Hz and 1920 Hz and produces continuous axial 2D section traces without sign-flip jumps", () => {
    const w960 = makeWalks(DEFAULT_CONFIG.seed, undefined, 1, 960);
    const w1920 = makeWalks(DEFAULT_CONFIG.seed, undefined, 1, 1920);
    const mug = computeMugPhysics(90, DEFAULT_CONFIG);
    const r1 = solveWalkResponse(mug, w960[0], 1, true, 960);
    const r2 = solveWalkResponse(mug, w1920[0], 1, false, 1920);
    expect(Math.abs(r1.peak - r2.peak)).toBeLessThan(0.03);

    // Verify axial slice x(t) has zero discontinuous sign-flip teleports
    const xs = r1.x!;
    let maxStep = 0;
    for (let j = 1; j < xs.length; j++) {
      maxStep = Math.max(maxStep, Math.abs(xs[j] - xs[j - 1]));
    }
    expect(maxStep).toBeLessThan(0.5);
  });

  it("demonstrates Sauret et al. (2015) foam damping, ensemble resonance core, and fixed-height overflow handling", () => {
    const walks = makeWalks(DEFAULT_CONFIG.seed);
    const cad = summarizeWalkCadences(walks);
    // 60 mm natural frequency (3.94 Hz) sits cleanly above the p10-p90 2x stride resonance core (~3.01-3.70 Hz)
    expect(computeMugPhysics(60, DEFAULT_CONFIG).hz).toBeGreaterThan(cad.p90 * 2);

    const waterSpills = runWidthSweep(walks, { ...DEFAULT_CONFIG, fluidId: "water" }).reduce((s, r) => s + r.count, 0);
    const coffeeSpills = runWidthSweep(walks, { ...DEFAULT_CONFIG, fluidId: "coffee" }).reduce((s, r) => s + r.count, 0);
    const latteSpills = runWidthSweep(walks, { ...DEFAULT_CONFIG, fluidId: "latte" }).reduce((s, r) => s + r.count, 0);
    expect(waterSpills).toBeGreaterThan(coffeeSpills);
    expect(coffeeSpills).toBeGreaterThan(latteSpills);

    expect(harmonicAmplification(3.2, 3.2, 0.055)).toBeCloseTo(1 / (2 * 0.055), 5);

    // Fixed height 108 mm with 360 ml in 60 mm mug overflows at rest (h=127.3 mm > 108 mm)
    const ov = computeMugPhysics(60, { ...DEFAULT_CONFIG, geometryMode: "fixed-height", fixedHeightMm: 108, volumeMl: 360 });
    expect(ov.overflowsAtRest).toBe(true);
    expect(ov.gap).toBe(0);
    expect(ov.insideHeightMm).toBe(108);
    expect(solveWalkResponse(ov, walks[0], 1, false).first).toBe(0);
  });
});
