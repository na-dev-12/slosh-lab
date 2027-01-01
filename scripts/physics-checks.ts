/**
 * Checks on the physics engine.
 *
 * Every check takes the engine as an argument, so the same list runs on the real engine
 * (npm test, npm run verify:physics) and on copies of it with a bug planted in the source
 * (npm run verify:plant-error).
 *
 * Expected values are written out here as plain numbers and formulas. They are not read back
 * from the engine, so changing a constant in the engine cannot move the target with it.
 */

import type * as EngineModule from "../src/physics/engine";

export type Engine = typeof EngineModule;

export interface CheckResult {
  ok: boolean;
  /** What was measured, in one short line. */
  detail: string;
}

export interface Check {
  name: string;
  run: (engine: Engine) => CheckResult;
}

const G = 9.81; // m/s^2
const XI = 1.8411837813406593; // first positive root of J1'(x) = 0
const HAND_SCALE = 0.625; // the engine's hand-motion strength, a tuning choice that is pinned here
const RATE_HZ = 960;

const fail = (detail: string): CheckResult => ({ ok: false, detail });
const verdict = (ok: boolean, detail: string): CheckResult => ({ ok, detail });

/** A walk whose only motion is the one given: forward position and sideways position in meters. */
function walkFrom(
  forward: (t: number) => number,
  sideways: (t: number) => number,
  seconds: number,
): EngineModule.SyntheticWalk {
  const n = Math.round(seconds * RATE_HZ);
  const path = new Float64Array(n + 1);
  const hand = new Float64Array(n + 1);
  const sway = new Float64Array(n + 1);
  for (let j = 0; j <= n; j++) {
    path[j] = forward(j / RATE_HZ);
    sway[j] = sideways(j / RATE_HZ);
  }
  return { id: 1, cadence: 0, intensity: 0, ramp: 0, path, hand, sway };
}

const still = () => 0;

/** Position whose acceleration is sum(A * sin(w * t)), starting at rest. */
function sinePath(tones: Array<[number, number]>) {
  return (t: number) => tones.reduce((s, [amp, w]) => s + (amp / w) * t - (amp / (w * w)) * Math.sin(w * t), 0);
}

function simpson(f: (u: number) => number, n = 2000): number {
  let s = f(0) + f(1);
  for (let i = 1; i < n; i++) s += f(i / n) * (i % 2 ? 4 : 2);
  return s / (3 * n);
}

const walkCache = new WeakMap<Engine, Map<string, EngineModule.SyntheticWalk[]>>();
function walksFor(engine: Engine, seed: number, rateHz = RATE_HZ): EngineModule.SyntheticWalk[] {
  let perEngine = walkCache.get(engine);
  if (!perEngine) {
    perEngine = new Map();
    walkCache.set(engine, perEngine);
  }
  const key = `${seed}@${rateHz}`;
  let walks = perEngine.get(key);
  if (!walks) {
    walks = engine.makeWalks(seed, undefined, 1, rateHz);
    perEngine.set(key, walks);
  }
  return walks;
}

function spillCount(engine: Engine, widthMm: number, cfg: EngineModule.SimulationConfig): number {
  const mug = engine.computeMugPhysics(widthMm, cfg);
  return walksFor(engine, cfg.seed).filter((w) => engine.solveWalkResponse(mug, w, cfg.strengthPct / 100, false).first !== null)
    .length;
}

function sweepTotal(engine: Engine, cfg: EngineModule.SimulationConfig): number {
  return engine.runWidthSweep(walksFor(engine, cfg.seed), cfg).reduce((s, r) => s + r.count, 0);
}

export const CHECKS: Check[] = [
  {
    name: "Bessel root",
    run: (e) => {
      const atRoot = Math.abs(e.besselJ1Prime(e.XI_11));
      const before = e.besselJ1Prime(XI - 1e-6);
      const after = e.besselJ1Prime(XI + 1e-6);
      let earlierRoot = false;
      for (let x = 0.01; x < XI - 0.01; x += 0.01) if (e.besselJ1Prime(x) <= 0) earlierRoot = true;
      const ok = atRoot < 1e-14 && Math.abs(e.XI_11 - XI) < 1e-12 && before > 0 && after < 0 && !earlierRoot;
      return verdict(ok, `|J1'(xi_11)| = ${atRoot.toExponential(2)} at xi_11 = ${e.XI_11}, first sign change of J1'`);
    },
  },
  {
    name: "first-mode share of a flat tilt",
    run: (e) => {
      // Project the flat tilt u = r/R onto the first mode shape with weight u, by numerical integration.
      const shape = (u: number) => e.radialSloshProfile(u);
      const projected = simpson((u) => u * u * shape(u)) / simpson((u) => u * shape(u) * shape(u));
      const formula = 2 / (XI * XI - 1);
      const ok =
        Math.abs(projected - formula) < 1e-6 &&
        Math.abs(e.MODAL_GAMMA_11 - formula) < 1e-12 &&
        Math.abs(shape(0)) < 1e-12 &&
        Math.abs(shape(1) - 1) < 1e-12;
      return verdict(ok, `projection ${projected.toFixed(6)}, 2/(xi^2-1) ${formula.toFixed(6)}, engine ${e.MODAL_GAMMA_11.toFixed(6)}`);
    },
  },
  {
    name: "slosh frequency formula",
    run: (e) => {
      // 60 mm mug, 300 ml, coffee preset (surface tension 0.05 N/m, density 1000 kg/m^3).
      const r = 0.03;
      const h = 300e-6 / (Math.PI * r * r);
      const k = XI / r;
      const expected = Math.sqrt((G * k + (0.05 / 1000) * k ** 3) * Math.tanh(k * h)) / (2 * Math.PI);
      const expectedGravityOnly = Math.sqrt(G * k * Math.tanh(k * h)) / (2 * Math.PI);
      const mug = e.computeMugPhysics(60, e.DEFAULT_CONFIG);
      // 107 mm is shallow enough (33 mm) that the depth factor tanh(k h) matters.
      const r2 = 0.0535;
      const h2 = 300e-6 / (Math.PI * r2 * r2);
      const k2 = XI / r2;
      const expected107 = Math.sqrt((G * k2 + (0.05 / 1000) * k2 ** 3) * Math.tanh(k2 * h2)) / (2 * Math.PI);
      const mug107 = e.computeMugPhysics(107, e.DEFAULT_CONFIG);
      const ok =
        Math.abs(mug.hz - expected) < 1e-9 &&
        Math.abs(mug.hzGravityOnly - expectedGravityOnly) < 1e-9 &&
        Math.abs(mug107.hz - expected107) < 1e-9 &&
        Math.abs(mug.h - h * 1000) < 1e-9;
      return verdict(ok, `60 mm: ${mug.hz.toFixed(3)} Hz (expected ${expected.toFixed(3)}), 107 mm: ${mug107.hz.toFixed(3)} Hz (expected ${expected107.toFixed(3)})`);
    },
  },
  {
    name: "frequency falls as the mug widens",
    run: (e) => {
      const hz = e.DIAMETERS_MM.map((w) => e.computeMugPhysics(w, e.DEFAULT_CONFIG).hz);
      const falling = hz.every((f, i) => i === 0 || f < hz[i - 1]);
      return verdict(falling && e.DIAMETERS_MM.length === 48, `${hz[0].toFixed(3)} Hz at ${e.DIAMETERS_MM[0]} mm down to ${hz[hz.length - 1].toFixed(3)} Hz at ${e.DIAMETERS_MM[hz.length - 1]} mm`);
    },
  },
  {
    name: "steady push, walk solver",
    run: (e) => {
      // A constant 1 m/s^2 forward acceleration must settle at a flat tilt: wall rise = -R * a / g.
      const mug = e.computeMugPhysics(80, { ...e.DEFAULT_CONFIG, fluidId: "latte" });
      const res = e.solveWalkResponse(mug, walkFrom((t) => 0.5 * t * t, still, 8), 1, true, RATE_HZ);
      const expected = -40 / G;
      const settled = res.x ? res.x[res.x.length - 1] : NaN;
      return verdict(Math.abs(settled - expected) < 0.005 * Math.abs(expected), `settled at ${settled.toFixed(4)} mm, flat tilt is ${expected.toFixed(4)} mm`);
    },
  },
  {
    name: "steady sideways push, walk solver",
    run: (e) => {
      // The same push sideways, through the hand channel, which the engine scales by its hand strength.
      const mug = { ...e.computeMugPhysics(80, { ...e.DEFAULT_CONFIG, fluidId: "latte" }), gap: 1 };
      const res = e.solveWalkResponse(mug, walkFrom(still, (t) => 0.5 * t * t, 8), 1, true, RATE_HZ);
      const expected = (-40 / G) * HAND_SCALE;
      const settled = res.z ? res.z[res.z.length - 1] : NaN;
      const ok = Math.abs(settled - expected) < 0.005 * Math.abs(expected) && res.first !== null && res.peak >= Math.abs(expected);
      return verdict(ok, `settled at ${settled.toFixed(4)} mm, expected ${expected.toFixed(4)} mm, counted as over a 1 mm rim: ${res.first !== null}`);
    },
  },
  {
    name: "shaking at the slosh frequency, walk solver",
    run: (e) => {
      // Drive at the mug's own frequency. Steady amplitude = (R a / g) * sqrt((gamma / (2 zeta))^2 + (1 - gamma)^2).
      const mug = e.computeMugPhysics(80, e.DEFAULT_CONFIG);
      const w = Math.sqrt(mug.w2);
      const accel = 0.2;
      const res = e.solveWalkResponse(mug, walkFrom(sinePath([[accel, w]]), still, 8), 1, true, RATE_HZ);
      const gamma = 2 / (XI * XI - 1);
      const expected = ((40 * accel) / G) * Math.hypot(gamma / (2 * 0.055), 1 - gamma);
      let measured = 0;
      if (res.x) for (let j = 6 * RATE_HZ; j < res.x.length; j++) measured = Math.max(measured, Math.abs(res.x[j]));
      return verdict(Math.abs(measured - expected) < 0.01 * expected, `amplitude ${measured.toFixed(3)} mm, closed form ${expected.toFixed(3)} mm`);
    },
  },
  {
    name: "walk solver against RK4",
    run: (e) => {
      // Two tones, one near the slosh frequency. RK4 integrates the same equation a different way.
      const mug = e.computeMugPhysics(90, e.DEFAULT_CONFIG);
      const tones: Array<[number, number]> = [
        [0.3, 2 * Math.PI * 1.7],
        [0.15, 2 * Math.PI * 3.1],
      ];
      const accel = (t: number) => tones.reduce((s, [amp, w]) => s + amp * Math.sin(w * t), 0);
      const res = e.solveWalkResponse(mug, walkFrom(sinePath(tones), still, 8), 1, true, RATE_HZ);
      const rk4 = e.solveForcedOscillatorRk4(mug, accel, 8, RATE_HZ);
      let worst = 0;
      let biggest = 0;
      if (res.x) {
        for (let j = 1; j < res.x.length; j++) {
          worst = Math.max(worst, Math.abs(res.x[j] - rk4[j]));
          biggest = Math.max(biggest, Math.abs(rk4[j]));
        }
      }
      return verdict(biggest > 1 && worst < 0.01 * biggest, `largest gap ${worst.toFixed(4)} mm on a ${biggest.toFixed(2)} mm swing`);
    },
  },
  {
    name: "half the time step",
    run: (e) => {
      const mug = e.computeMugPhysics(90, e.DEFAULT_CONFIG);
      const coarse = walksFor(e, e.DEFAULT_SEED, 960);
      const fine = walksFor(e, e.DEFAULT_SEED, 1920);
      let worst = 0;
      for (let i = 0; i < 10; i++) {
        const a = e.solveWalkResponse(mug, coarse[i], 1, false, 960);
        const b = e.solveWalkResponse(mug, fine[i], 1, false, 1920);
        worst = Math.max(worst, Math.abs(a.peak - b.peak));
      }
      return verdict(worst < 0.05, `peak rise moves by at most ${worst.toFixed(4)} mm between 960 and 1920 steps a second`);
    },
  },
  {
    name: "overfull mug",
    run: (e) => {
      const full = e.computeMugPhysics(60, { ...e.DEFAULT_CONFIG, geometryMode: "fixed-height", fixedHeightMm: 108, volumeMl: 360 });
      const overflow = full.overflowsAtRest && full.gap === 0 && full.insideHeightMm === 108;
      const firstWalk = walksFor(e, e.DEFAULT_SEED)[0];
      const spillsAtOnce = e.solveWalkResponse(full, firstWalk, 1, false).first === 0;
      const equalGap = e.computeMugPhysics(107, e.DEFAULT_CONFIG).gap === 10;
      return verdict(overflow && spillsAtOnce && equalGap, `360 ml in a 108 mm tall, 60 mm wide mug: depth ${full.h.toFixed(1)} mm, overflows at rest: ${overflow}`);
    },
  },
  {
    name: "pinned counts, default seed",
    run: (e) => {
      // The walk generator and hand strength are tuning choices with no closed form, so their output is pinned.
      const got = [60, 80, 107].map((w) => spillCount(e, w, e.DEFAULT_CONFIG));
      const want = [10, 90, 109];
      const cadence = e.summarizeWalkCadences(walksFor(e, e.DEFAULT_SEED));
      const bandOk = Math.abs(2 * cadence.p10 - 3.01) < 0.005 && Math.abs(2 * cadence.p90 - 3.695) < 0.005;
      const ok = e.DEFAULT_SEED === 300120 && got.every((n, i) => n === want[i]) && bandOk;
      return verdict(ok, `60 mm ${got[0]}/120, 80 mm ${got[1]}/120, 107 mm ${got[2]}/120; twice the step rate ${(2 * cadence.p10).toFixed(3)} to ${(2 * cadence.p90).toFixed(3)} Hz`);
    },
  },
  {
    name: "width against slosh rate",
    run: (e) => {
      // Swap the two things that change with width. A mug keeps its radius and takes the other mug's slosh rate.
      const narrow = e.computeMugPhysics(60, e.DEFAULT_CONFIG);
      const wide = e.computeMugPhysics(107, e.DEFAULT_CONFIG);
      const walks = walksFor(e, e.DEFAULT_SEED);
      const spills = (mug: EngineModule.MugPhysics) => walks.filter((w) => e.solveWalkResponse(mug, w, 1, false).first !== null).length;
      const wideRadiusNarrowRate = spills({ ...wide, w2: narrow.w2, hz: narrow.hz });
      const narrowRadiusWideRate = spills({ ...narrow, w2: wide.w2, hz: wide.hz });
      return verdict(
        wideRadiusNarrowRate === 110 && narrowRadiusWideRate === 0,
        `107 mm radius at the 60 mm slosh rate ${wideRadiusNarrowRate}/120, 60 mm radius at the 107 mm slosh rate ${narrowRadiusWideRate}/120`,
      );
    },
  },
  {
    name: "same tilt allowance for every mug",
    run: (e) => {
      // Room below the rim in proportion to width (10 mm at 80 mm). What is left is the match between slosh rate and steps.
      const cfg: EngineModule.SimulationConfig = { ...e.DEFAULT_CONFIG, geometryMode: "equal-tilt" };
      const got = [60, 77, 107].map((w) => spillCount(e, w, cfg));
      const want = [52, 94, 17];
      const gaps = [60, 80, 107].map((w) => e.computeMugPhysics(w, cfg).gap);
      const gapsOk = Math.abs(gaps[0] - 7.5) < 1e-9 && Math.abs(gaps[1] - 10) < 1e-9 && Math.abs(gaps[2] - 13.375) < 1e-9;
      return verdict(gapsOk && got.every((n, i) => n === want[i]), `60 mm ${got[0]}/120, 77 mm ${got[1]}/120, 107 mm ${got[2]}/120 with ${gaps.map((g) => g.toFixed(1)).join(", ")} mm of room at 60, 80, 107 mm`);
    },
  },
  {
    name: "more room, fewer spills",
    run: (e) => {
      const totals = [8, 10, 14].map((gapMm) => sweepTotal(e, { ...e.DEFAULT_CONFIG, gapMm }));
      return verdict(totals[0] >= totals[1] && totals[1] >= totals[2], `8, 10 and 14 mm gaps: ${totals.join(", ")} spills in 5760 walks`);
    },
  },
  {
    name: "more damping, fewer spills",
    run: (e) => {
      const ids: EngineModule.FluidId[] = ["water", "coffee", "espresso", "latte"];
      const totals = ids.map((fluidId) => sweepTotal(e, { ...e.DEFAULT_CONFIG, fluidId }));
      const want = [4412, 3665, 1879, 1037];
      return verdict(totals.every((n, i) => n === want[i]), `water ${totals[0]}, coffee ${totals[1]}, crema ${totals[2]}, latte ${totals[3]} spills in 5760 walks`);
    },
  },
];

export interface NamedResult extends CheckResult {
  name: string;
}

/** Run the checks in order. With stopAtFirstFailure, return as soon as one fails. */
export function runChecks(engine: Engine, stopAtFirstFailure = false): NamedResult[] {
  const results: NamedResult[] = [];
  for (const check of CHECKS) {
    let result: CheckResult;
    try {
      result = check.run(engine);
    } catch (err) {
      result = fail(`threw: ${err instanceof Error ? err.message : String(err)}`);
    }
    results.push({ name: check.name, ...result });
    if (!result.ok && stopAtFirstFailure) break;
  }
  return results;
}
