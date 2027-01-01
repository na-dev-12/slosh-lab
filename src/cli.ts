#!/usr/bin/env tsx
/**
 * Slosh Lab CLI — Reproducible cylindrical slosh-resonance & foam-damping sweep.
 *
 * Examples:
 *   npm run cli -- --diameters 60,70,80,90,104 --fluid coffee --gap 10
 *   npm run cli -- --sweep --fluid latte --csv sweep-latte.csv
 */

import fs from "node:fs";
import {
  computeMugPhysics,
  DEFAULT_CONFIG,
  FLUID_PRESETS,
  makeWalks,
  runWidthSweep,
  solveWalkResponse,
  uncoversFloor,
  type FluidId,
  type GeometryMode,
  type MugPhysics,
  type SimulationConfig,
  type WalkResponse,
} from "./physics/engine";

const HELP = `Slosh Lab CLI — Cylindrical Fluid-Slosh Resonance & Foam-Damping Simulator

Usage:
  npm run cli -- [options]

Options:
  --diameters 60,70,80,90,104   Comma-separated inner diameters in mm (50–120)
  --sweep                       Run full 48-width × 120-walk (5,760-trial) sweep
  --fluid coffee|water|espresso|latte   Fluid & foam damping preset (default: coffee)
  --mode equal-gap|fixed-height|equal-tilt   Geometry mode (default: equal-gap)
  --gap <mm>                    Initial rim headspace in mm (default: 10)
  --volume <ml>                 Liquid volume in ml (default: 300)
  --pace <pct>                  Walking cadence scaling % (default: 100)
  --strength <pct>              Hand excitation amplitude % (default: 100)
  --seed <int>                  Deterministic PRNG seed (default: 300120)
  --seeds <n>                   Repeat over n seeds in a row, starting at --seed, and print the spread
  --gravity-only                Omit capillary surface-tension term (sigma/rho)*k^3
  --csv <path>                  Write 48-width sweep summary CSV (with --sweep)
  -h, --help                    Show this help message`;

const VALUE_FLAGS = ["--diameters", "--fluid", "--mode", "--gap", "--volume", "--pace", "--strength", "--seed", "--seeds", "--csv"] as const;
const SWITCHES = ["--sweep", "--gravity-only", "--help", "-h"] as const;
const MODES: GeometryMode[] = ["equal-gap", "fixed-height", "equal-tilt"];
const DEFAULT_DIAMETERS = [60, 70, 80, 90, 104];
const MIN_DIAMETER_MM = 50;
const MAX_DIAMETER_MM = 120;
const MAX_SEEDS = 1000;

type ValueFlag = (typeof VALUE_FLAGS)[number];
type Switch = (typeof SWITCHES)[number];

class UsageError extends Error {}

const joined = (items: string[], last: string) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}` : items[0]);
const listOf = (items: string[]) => joined(items, "and");
const choiceOf = (items: string[]) => joined(items, "or");

/** Split the arguments into flags with a value and switches. Anything else is an error. */
function readArgs(argv: string[]): { values: Map<ValueFlag, string>; switches: Set<Switch> } {
  const values = new Map<ValueFlag, string>();
  const switches = new Set<Switch>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((SWITCHES as readonly string[]).includes(arg)) {
      switches.add(arg as Switch);
    } else if ((VALUE_FLAGS as readonly string[]).includes(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new UsageError(`${arg} needs a value`);
      values.set(arg as ValueFlag, value);
      i++;
    } else {
      throw new UsageError(`unknown option '${arg}'`);
    }
  }
  return { values, switches };
}

function numberFor(flag: ValueFlag, text: string, rule: "zero or more" | "more than zero"): number {
  const n = text.trim() === "" ? NaN : Number(text);
  if (!Number.isFinite(n)) throw new UsageError(`${flag} must be a number, got '${text}'`);
  if (rule === "zero or more" ? n < 0 : n <= 0) throw new UsageError(`${flag} must be ${rule}, got ${text}`);
  return n;
}

function wholeNumberFor(flag: ValueFlag, text: string, min: number, max: number): number {
  const n = text.trim() === "" ? NaN : Number(text);
  if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`${flag} must be a whole number from ${min} to ${max}, got '${text}'`);
  return n;
}

function diametersFor(text: string): number[] {
  const parts = text.split(",").map((s) => s.trim());
  const notNumbers = parts.filter((s) => s === "" || !Number.isFinite(Number(s)));
  if (notNumbers.length > 0) throw new UsageError(`--diameters must be numbers separated by commas, got ${listOf(notNumbers.map((s) => `'${s}'`))}`);
  const outside = parts.filter((s) => Number(s) < MIN_DIAMETER_MM || Number(s) > MAX_DIAMETER_MM);
  if (outside.length > 0) {
    throw new UsageError(`--diameters must be from ${MIN_DIAMETER_MM} to ${MAX_DIAMETER_MM} mm, got ${listOf(outside)}`);
  }
  return parts.map(Number);
}

interface CliOptions {
  cfg: SimulationConfig;
  sweep: boolean;
  csvPath: string | null;
  diameters: number[];
  /** How many seeds in a row to run, or null for the usual single run. */
  seeds: number | null;
}

function optionsFrom(values: Map<ValueFlag, string>, switches: Set<Switch>): CliOptions {
  const fluidId = values.get("--fluid") ?? "coffee";
  if (!(fluidId in FLUID_PRESETS)) {
    throw new UsageError(`unknown fluid '${fluidId}'. Choose ${choiceOf(Object.keys(FLUID_PRESETS))}`);
  }
  const mode = values.get("--mode") ?? "equal-gap";
  if (!(MODES as string[]).includes(mode)) throw new UsageError(`unknown mode '${mode}'. Choose ${choiceOf(MODES)}`);

  const sweep = switches.has("--sweep");
  if (values.has("--csv") && !sweep) throw new UsageError("--csv only works together with --sweep");
  if (values.has("--diameters") && sweep) throw new UsageError("--sweep always runs every width from 60 to 107 mm, so it cannot take --diameters");
  if (values.has("--seeds") && sweep) throw new UsageError("--seeds works with --diameters, not with --sweep");
  if (values.has("--gap") && mode === "fixed-height") {
    throw new UsageError(`--gap has no effect with --mode fixed-height, where every mug is ${DEFAULT_CONFIG.fixedHeightMm} mm tall inside`);
  }

  const cfg: SimulationConfig = {
    ...DEFAULT_CONFIG,
    fluidId: fluidId as FluidId,
    geometryMode: mode as GeometryMode,
    gapMm: values.has("--gap") ? numberFor("--gap", values.get("--gap")!, "zero or more") : DEFAULT_CONFIG.gapMm,
    volumeMl: values.has("--volume") ? numberFor("--volume", values.get("--volume")!, "more than zero") : DEFAULT_CONFIG.volumeMl,
    pacePct: values.has("--pace") ? numberFor("--pace", values.get("--pace")!, "more than zero") : 100,
    strengthPct: values.has("--strength") ? numberFor("--strength", values.get("--strength")!, "zero or more") : 100,
    seed: values.has("--seed") ? wholeNumberFor("--seed", values.get("--seed")!, 0, 4294967295) : DEFAULT_CONFIG.seed,
    includeCapillary: !switches.has("--gravity-only"),
  };
  return {
    cfg,
    sweep,
    csvPath: values.get("--csv") ?? null,
    diameters: values.has("--diameters") ? diametersFor(values.get("--diameters")!) : DEFAULT_DIAMETERS,
    seeds: values.has("--seeds") ? wholeNumberFor("--seeds", values.get("--seeds")!, 1, Math.min(MAX_SEEDS, 4294967296 - cfg.seed)) : null,
  };
}

const TOO_SHALLOW = "which would uncover the mug floor. The model does not cover that";

/** How many walks take this mug out of the model's range because the coffee is too shallow. */
const shallowWalks = (mug: MugPhysics, list: WalkResponse[]) => list.filter((r) => uncoversFloor(mug, r)).length;

function warnIfTooShallow(mug: MugPhysics, list: WalkResponse[]): void {
  const walks = shallowWalks(mug, list);
  if (walks === 0) return;
  console.error(
    `warning: ${mug.width} mm: ${mug.h.toFixed(1)} mm of coffee under ${mug.gap.toFixed(1)} mm of room. ` +
      `On ${walks} of ${list.length} walks the rise is at least the depth, ${TOO_SHALLOW}, so do not trust this count.`,
  );
}

function runSweep({ cfg, csvPath }: CliOptions): void {
  const fluid = FLUID_PRESETS[cfg.fluidId];
  const rows = runWidthSweep(makeWalks(cfg.seed, undefined, cfg.pacePct / 100), cfg);
  const minRow = rows.reduce((a, b) => (a.count <= b.count ? a : b));
  const maxRow = rows.reduce((a, b) => (a.count >= b.count ? a : b));
  console.log(`Slosh Lab 48-Width Sweep (${fluid.name}, ζ=${fluid.zeta}, mode=${cfg.geometryMode}, seed=${cfg.seed})`);
  console.log(`  Lowest spills : ${minRow.width} mm (${minRow.hz.toFixed(2)} Hz) -> ${minRow.count}/120 (${minRow.spillPct}%)`);
  console.log(`  Highest spills: ${maxRow.width} mm (${maxRow.hz.toFixed(2)} Hz) -> ${maxRow.count}/120 (${maxRow.spillPct}%)`);

  if (csvPath) {
    const lines = [
      "diameter_mm,fill_depth_mm,rim_gap_mm,inside_height_mm,f11_Hz,bond_number,zeta,spills_per_120,spill_pct",
      ...rows.map((r) =>
        [r.width, r.h.toFixed(3), r.gap.toFixed(2), r.insideHeightMm.toFixed(3), r.hz.toFixed(4), r.bondNumber.toFixed(1), r.zeta, r.count, r.spillPct.toFixed(2)].join(","),
      ),
    ];
    fs.writeFileSync(csvPath, lines.join("\n") + "\n", "utf-8");
    console.log(`  Wrote ${rows.length} rows to ${csvPath}`);
  }
  const shallow = rows.filter((row) => shallowWalks(row, row.list) > 0);
  if (shallow.length === 1) warnIfTooShallow(shallow[0], shallow[0].list);
  if (shallow.length > 1) {
    console.error(
      `warning: ${shallow.length} widths between ${shallow[0].width} and ${shallow[shallow.length - 1].width} mm have coffee so shallow that the rise is at least the depth, ` +
        `${TOO_SHALLOW}, so do not trust those counts.`,
    );
  }
}

function runComparison({ cfg, diameters }: CliOptions): void {
  const fluid = FLUID_PRESETS[cfg.fluidId];
  const walks = makeWalks(cfg.seed, undefined, cfg.pacePct / 100);
  console.log(`Slosh Lab Comparison (${fluid.name}, ζ=${fluid.zeta}, ${cfg.volumeMl} ml, mode=${cfg.geometryMode}, seed=${cfg.seed})`);
  console.log("Diameter | Fill Depth | Rim Gap |  f_11 (Hz) | Bond Bo | Spills / 120");
  console.log("---------+------------+---------+------------+---------+-------------");
  const results = diameters.map((w) => {
    const mug = computeMugPhysics(w, cfg);
    return { mug, list: walks.map((wk) => solveWalkResponse(mug, wk, cfg.strengthPct / 100, false)) };
  });
  for (const { mug: m, list } of results) {
    const spills = list.filter((r) => r.first !== null).length;
    console.log(
      `${String(m.width).padStart(5)} mm | ${m.h.toFixed(1).padStart(7)} mm | ${m.gap.toFixed(1).padStart(4)} mm | ${m.hz.toFixed(3).padStart(7)} Hz | ${m.bondNumber.toFixed(0).padStart(7)} | ${String(spills).padStart(3)} / 120 (${((100 * spills) / 120).toFixed(1)}%)`,
    );
  }
  for (const { mug, list } of results) warnIfTooShallow(mug, list);
}

const median = (sorted: number[]) =>
  sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;

/** The same comparison on several seeds in a row, so the run-to-run spread is visible. */
function runSeedSpread({ cfg, diameters }: CliOptions, seeds: number): void {
  const fluid = FLUID_PRESETS[cfg.fluidId];
  const mugs = diameters.map((w) => computeMugPhysics(w, cfg));
  const counts = mugs.map(() => [] as number[]);
  const shallow = mugs.map(() => 0);
  for (let i = 0; i < seeds; i++) {
    const walks = makeWalks(cfg.seed + i, undefined, cfg.pacePct / 100);
    mugs.forEach((mug, k) => {
      const list = walks.map((wk) => solveWalkResponse(mug, wk, cfg.strengthPct / 100, false));
      counts[k].push(list.filter((r) => r.first !== null).length);
      shallow[k] += shallowWalks(mug, list);
    });
  }

  console.log(
    `Slosh Lab Seed Spread (${fluid.name}, ζ=${fluid.zeta}, ${cfg.volumeMl} ml, mode=${cfg.geometryMode}, seeds ${cfg.seed} to ${cfg.seed + seeds - 1})`,
  );
  console.log("Spills per 120 walks, over " + seeds + (seeds === 1 ? " seed" : " seeds"));
  console.log("Diameter | Fewest | Median |  Most |    Total");
  console.log("---------+--------+--------+-------+---------");
  mugs.forEach((mug, k) => {
    const sorted = [...counts[k]].sort((a, b) => a - b);
    const total = sorted.reduce((a, b) => a + b, 0);
    console.log(
      `${String(mug.width).padStart(5)} mm | ${String(sorted[0]).padStart(6)} | ${String(median(sorted)).padStart(6)} | ${String(sorted[sorted.length - 1]).padStart(5)} | ${total} / ${120 * seeds}`,
    );
  });
  if (mugs.length > 1) {
    const first = counts[0];
    const last = counts[counts.length - 1];
    const more = last.filter((n, i) => n > first[i]).length;
    const fewer = last.filter((n, i) => n < first[i]).length;
    console.log(
      `${mugs[mugs.length - 1].width} mm spilled more than ${mugs[0].width} mm on ${more} of ${seeds} seeds, fewer on ${fewer}, the same on ${seeds - more - fewer}.`,
    );
  }
  mugs.forEach((mug, k) => {
    if (shallow[k] === 0) return;
    console.error(
      `warning: ${mug.width} mm: ${mug.h.toFixed(1)} mm of coffee under ${mug.gap.toFixed(1)} mm of room. ` +
        `On ${shallow[k]} of ${120 * seeds} walks the rise is at least the depth, ${TOO_SHALLOW}, so do not trust these counts.`,
    );
  });
}

function main(argv: string[]): number {
  let options: CliOptions;
  try {
    const { values, switches } = readArgs(argv);
    if (switches.has("--help") || switches.has("-h")) {
      console.log(HELP);
      return 0;
    }
    options = optionsFrom(values, switches);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    console.error(`slosh-lab: ${err.message}`);
    console.error("Run 'npm run cli -- --help' to see the options.");
    return 1;
  }
  if (options.sweep) runSweep(options);
  else if (options.seeds !== null) runSeedSpread(options, options.seeds);
  else runComparison(options);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
