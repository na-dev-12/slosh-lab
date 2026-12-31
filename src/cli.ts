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
  DIAMETERS_MM,
  FLUID_PRESETS,
  makeWalks,
  runWidthSweep,
  solveWalkResponse,
  type FluidId,
  type GeometryMode,
  type SimulationConfig,
} from "./physics/engine";

function parseArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const hasFlag = (flag: string) => process.argv.includes(flag);

if (hasFlag("--help") || hasFlag("-h")) {
  console.log(`Slosh Lab CLI — Cylindrical Fluid-Slosh Resonance & Foam-Damping Simulator

Usage:
  npm run cli -- [options]

Options:
  --diameters 60,70,80,90,104   Comma-separated inner diameters in mm (50–120)
  --sweep                       Run full 48-width × 120-walk (5,760-trial) sweep
  --fluid coffee|water|espresso|latte   Fluid & foam damping preset (default: coffee)
  --mode equal-gap|fixed-height Geometry mode (default: equal-gap)
  --gap <mm>                    Initial rim headspace in mm (default: 10)
  --volume <ml>                 Liquid volume in ml (default: 300)
  --pace <pct>                  Walking cadence scaling % (default: 100)
  --strength <pct>              Hand excitation amplitude % (default: 100)
  --seed <int>                  Deterministic PRNG seed (default: 300120)
  --gravity-only                Omit capillary surface-tension term (sigma/rho)*k^3
  --csv <path>                  Write 48-width sweep summary CSV (with --sweep)
  -h, --help                    Show this help message`);
  process.exit(0);
}

const fluidArg = parseArg("--fluid", "coffee") as FluidId;
if (!(fluidArg in FLUID_PRESETS)) {
  console.error(`Unknown fluid '${fluidArg}'. Valid options: ${Object.keys(FLUID_PRESETS).join(", ")}`);
  process.exit(1);
}

const modeArg = parseArg("--mode", "equal-gap") as GeometryMode;
const cfg: SimulationConfig = {
  ...DEFAULT_CONFIG,
  fluidId: fluidArg,
  geometryMode: modeArg === "fixed-height" ? "fixed-height" : "equal-gap",
  gapMm: Number(parseArg("--gap", String(DEFAULT_CONFIG.gapMm))),
  volumeMl: Number(parseArg("--volume", String(DEFAULT_CONFIG.volumeMl))),
  pacePct: Number(parseArg("--pace", "100")),
  strengthPct: Number(parseArg("--strength", "100")),
  seed: Number(parseArg("--seed", String(DEFAULT_CONFIG.seed))),
  includeCapillary: !hasFlag("--gravity-only"),
};

const walks = makeWalks(cfg.seed, undefined, cfg.pacePct / 100);
const fluid = FLUID_PRESETS[cfg.fluidId];

if (hasFlag("--sweep")) {
  const rows = runWidthSweep(walks, cfg);
  const minRow = rows.reduce((a, b) => (a.count <= b.count ? a : b));
  const maxRow = rows.reduce((a, b) => (a.count >= b.count ? a : b));
  console.log(`Slosh Lab 48-Width Sweep (${fluid.name}, ζ=${fluid.zeta}, mode=${cfg.geometryMode}, seed=${cfg.seed})`);
  console.log(`  Lowest spills : ${minRow.width} mm (${minRow.hz.toFixed(2)} Hz) -> ${minRow.count}/120 (${minRow.spillPct}%)`);
  console.log(`  Highest spills: ${maxRow.width} mm (${maxRow.hz.toFixed(2)} Hz) -> ${maxRow.count}/120 (${maxRow.spillPct}%)`);

  const csvOut = parseArg("--csv", "");
  if (csvOut) {
    const lines = [
      "diameter_mm,fill_depth_mm,rim_gap_mm,inside_height_mm,f11_Hz,bond_number,zeta,spills_per_120,spill_pct",
      ...rows.map((r) =>
        [r.width, r.h.toFixed(3), r.gap.toFixed(2), r.insideHeightMm.toFixed(3), r.hz.toFixed(4), r.bondNumber.toFixed(1), r.zeta, r.count, r.spillPct.toFixed(2)].join(","),
      ),
    ];
    fs.writeFileSync(csvOut, lines.join("\n") + "\n", "utf-8");
    console.log(`  Wrote ${rows.length} rows to ${csvOut}`);
  }
} else {
  const widths = parseArg("--diameters", "60,70,80,90,104")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= 50 && n <= 120);

  console.log(`Slosh Lab Comparison (${fluid.name}, ζ=${fluid.zeta}, ${cfg.volumeMl} ml, mode=${cfg.geometryMode}, seed=${cfg.seed})`);
  console.log("Diameter | Fill Depth | Rim Gap |  f_11 (Hz) | Bond Bo | Spills / 120");
  console.log("---------+------------+---------+------------+---------+-------------");
  for (const w of widths.length > 0 ? widths : [DIAMETERS_MM[0], 70, 80, 90]) {
    const m = computeMugPhysics(w, cfg);
    const list = walks.map((wk) => solveWalkResponse(m, wk, cfg.strengthPct / 100, false));
    const spills = list.filter((r) => r.first !== null).length;
    console.log(
      `${String(w).padStart(5)} mm | ${m.h.toFixed(1).padStart(7)} mm | ${m.gap.toFixed(1).padStart(4)} mm | ${m.hz.toFixed(3).padStart(7)} Hz | ${m.bondNumber.toFixed(0).padStart(7)} | ${String(spills).padStart(3)} / 120 (${((100 * spills) / 120).toFixed(1)}%)`,
    );
  }
}
