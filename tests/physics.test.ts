import { beforeEach, describe, expect, it } from "vitest";
import * as engine from "../src/physics/engine";
import { CHECKS } from "../scripts/physics-checks";

// The checks are long stretches of arithmetic. Pause between them so the test runner can report progress.
beforeEach(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe("physics checks on the engine", () => {
  for (const check of CHECKS) {
    it(check.name, () => {
      const result = check.run(engine);
      expect(result.ok, result.detail).toBe(true);
    });
  }
});

describe("other engine behavior", () => {
  it("RK4 reference solver settles at a flat tilt under a steady push", () => {
    const mug = engine.computeMugPhysics(80, { ...engine.DEFAULT_CONFIG, fluidId: "latte" });
    const trace = engine.solveForcedOscillatorRk4(mug, () => 1.0, 6.0, 960);
    expect(trace[trace.length - 1]).toBeCloseTo(-40 / 9.81, 2);
  });

  it("wall-rise trace has no jumps between steps", () => {
    const walks = engine.makeWalks(engine.DEFAULT_SEED);
    const mug = engine.computeMugPhysics(90, engine.DEFAULT_CONFIG);
    const xs = engine.solveWalkResponse(mug, walks[0], 1, true, 960).x!;
    let maxStep = 0;
    for (let j = 1; j < xs.length; j++) maxStep = Math.max(maxStep, Math.abs(xs[j] - xs[j - 1]));
    expect(maxStep).toBeLessThan(0.5);
  });

  it("gain at the slosh rate is 1 / (2 * damping)", () => {
    expect(engine.harmonicAmplification(3.2, 3.2, 0.055)).toBeCloseTo(1 / (2 * 0.055), 5);
  });

  it("60 mm slosh rate is above twice the step rate of 9 in 10 default walks", () => {
    const cadence = engine.summarizeWalkCadences(engine.makeWalks(engine.DEFAULT_SEED));
    expect(engine.computeMugPhysics(60, engine.DEFAULT_CONFIG).hz).toBeGreaterThan(cadence.p90 * 2);
  });
});
