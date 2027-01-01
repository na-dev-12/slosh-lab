#!/usr/bin/env tsx
/**
 * npm run verify:physics      Runs the physics checks on the engine and prints what each one measured.
 * npm run verify:plant-error  Plants one bug at a time in a copy of src/physics/engine.ts and confirms
 *                             the same checks fail for every one of them.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as realEngine from "../src/physics/engine";
import { runChecks, type Engine } from "./physics-checks";

interface PlantedBug {
  name: string;
  /** Source text in engine.ts. Must occur exactly once. */
  find: string;
  replace: string;
}

const PLANTED_BUGS: PlantedBug[] = [
  { name: "gravity set to 8.5", find: "export const GRAVITY = 9.81;", replace: "export const GRAVITY = 8.5;" },
  { name: "Bessel root set to 1.86", find: "export const XI_11 = 1.8411837813406593;", replace: "export const XI_11 = 1.86;" },
  {
    name: "first-mode share set to 1",
    find: "export const MODAL_GAMMA_11 = 2 / (XI_11 * XI_11 - 1);",
    replace: "export const MODAL_GAMMA_11 = 1;",
  },
  {
    name: "forcing doubled in the walk solver",
    find: "const c = (-MODAL_GAMMA_11 * mug.r * mug.w2) / (GRAVITY * (1 + d));",
    replace: "const c = (-2 * MODAL_GAMMA_11 * mug.r * mug.w2) / (GRAVITY * (1 + d));",
  },
  {
    name: "sign of the quasi-static term flipped",
    find: "const qsCoeff = (-(1 - MODAL_GAMMA_11) * mug.r * rateHz * rateHz) / GRAVITY;",
    replace: "const qsCoeff = ((1 - MODAL_GAMMA_11) * mug.r * rateHz * rateHz) / GRAVITY;",
  },
  { name: "sideways motion left out of the rise", find: "const rise2 = xx * xx + zz * zz;", replace: "const rise2 = xx * xx;" },
  { name: "depth factor tanh(k h) removed", find: "const tanhKh = Math.tanh(kM * hM);", replace: "const tanhKh = 1;" },
  {
    name: "damping halved in the walk solver",
    find: "const d = (mug.zeta * omega) / rateHz;",
    replace: "const d = (0.5 * mug.zeta * omega) / rateHz;",
  },
  { name: "hand strength raised to 1.0", find: "export const DEFAULT_SCALE = 0.625;", replace: "export const DEFAULT_SCALE = 1.0;" },
  {
    name: "surface tension term dropped",
    find: "(GRAVITY * kM + (fluid.sigma / fluid.rho) * kM * kM * kM) * tanhKh",
    replace: "GRAVITY * kM * tanhKh",
  },
  { name: "radius taken as the full width", find: "const r = widthMm / 2; // mm", replace: "const r = widthMm; // mm" },
  { name: "fill depth halved", find: "const h = volumeMm3 / (Math.PI * r * r);", replace: "const h = volumeMm3 / (2 * Math.PI * r * r);" },
  { name: "step rate centered on 1.9", find: "export const DEFAULT_CENTER_HZ = 1.68;", replace: "export const DEFAULT_CENTER_HZ = 1.9;" },
  { name: "hand swing doubled", find: "0.0055 * Math.sin(phase)", replace: "0.011 * Math.sin(phase)" },
  { name: "walk-to-walk spread removed", find: "export const DEFAULT_SPREAD = 0.277;", replace: "export const DEFAULT_SPREAD = 0;" },
  {
    name: "equal-tilt room not scaled with width",
    find: "const tiltGap = (cfg.gapMm * widthMm) / EQUAL_TILT_REFERENCE_MM;",
    replace: "const tiltGap = cfg.gapMm;",
  },
  {
    name: "spill needs 1.4 times the gap",
    find: "if (first === null && rise2 > gap2) {",
    replace: "if (first === null && rise2 > 2 * gap2) {",
  },
];

function verify(): number {
  const results = runChecks(realEngine);
  for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}: ${r.detail}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`${results.length - failed} of ${results.length} physics checks passed`);
  return failed === 0 ? 0 : 1;
}

async function plantErrors(): Promise<number> {
  const control = runChecks(realEngine);
  const broken = control.filter((r) => !r.ok);
  if (broken.length > 0) {
    for (const r of broken) console.error(`FAIL ${r.name}: ${r.detail}`);
    console.error("the checks fail on the real engine, so planting bugs would prove nothing");
    return 1;
  }
  console.log(`${control.length} of ${control.length} checks pass on the real engine`);

  const enginePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "physics", "engine.ts");
  const source = fs.readFileSync(enginePath, "utf-8");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slosh-lab-planted-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{ "type": "module" }\n');

  let missed = 0;
  try {
    for (const [i, bug] of PLANTED_BUGS.entries()) {
      if (source.split(bug.find).length !== 2) {
        console.error(`cannot plant "${bug.name}": its source line is not in engine.ts exactly once`);
        missed++;
        continue;
      }
      const file = path.join(dir, `engine-${i}.ts`);
      fs.writeFileSync(file, source.replace(bug.find, bug.replace));
      const planted = (await import(pathToFileURL(file).href)) as Engine;
      const firstFailure = runChecks(planted, true).find((r) => !r.ok);
      if (firstFailure) {
        console.log(`caught ${bug.name}: "${firstFailure.name}" failed (${firstFailure.detail})`);
      } else {
        console.error(`MISSED ${bug.name}: every check still passed`);
        missed++;
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log(`caught ${PLANTED_BUGS.length - missed} of ${PLANTED_BUGS.length} planted bugs`);
  return missed === 0 ? 0 : 1;
}

process.exit(process.argv.includes("--plant-error") ? await plantErrors() : verify());
