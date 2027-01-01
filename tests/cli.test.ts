import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Run the command-line tool the way `npm run cli --` does and return what it printed. */
function cli(...args: string[]) {
  const run = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], { cwd: ROOT, encoding: "utf-8" });
  return { code: run.status, out: run.stdout, err: run.stderr };
}

describe("command line: bad input is refused", { timeout: 30_000 }, () => {
  const cases: Array<[string, string[], RegExp]> = [
    ["a gap that is not a number", ["--diameters", "80", "--gap", "abc"], /--gap must be a number/],
    ["a negative gap", ["--diameters", "80", "--gap", "-10"], /--gap must be zero or more/],
    ["a volume that is not a number", ["--diameters", "80", "--volume", "abc"], /--volume must be a number/],
    ["a volume of zero", ["--diameters", "80", "--volume", "0"], /--volume must be more than zero/],
    ["widths that are not numbers", ["--diameters", "abc"], /--diameters must be numbers/],
    ["widths outside 50 to 120 mm", ["--diameters", "40,80,200"], /got 40 and 200/],
    ["an unknown mode", ["--diameters", "80", "--mode", "banana"], /unknown mode 'banana'/],
    ["a seed that is not a whole number", ["--diameters", "80", "--seed", "abc"], /--seed must be a whole number/],
    ["an unknown option", ["--diameters", "80", "--bogus-flag"], /unknown option '--bogus-flag'/],
    ["--csv without --sweep", ["--diameters", "80", "--csv", "out.csv"], /--csv only works together with --sweep/],
    ["a flag with its value missing", ["--diameters", "80", "--gap"], /--gap needs a value/],
    ["an unknown fluid", ["--fluid", "tea"], /unknown fluid 'tea'/i],
    ["--diameters together with --sweep", ["--sweep", "--diameters", "80"], /cannot take --diameters/],
    ["--gap with a fixed mug height", ["--mode", "fixed-height", "--gap", "12"], /--gap has no effect/],
    ["a seed count of zero", ["--seeds", "0"], /--seeds must be a whole number from 1 to 1000/],
    ["--seeds together with --sweep", ["--sweep", "--seeds", "3"], /--seeds works with --diameters/],
  ];
  for (const [name, args, message] of cases) {
    it(name, () => {
      const run = cli(...args);
      expect(run.err).toMatch(message);
      expect(run.out).toBe("");
      expect(run.code).toBe(1);
    });
  }
});

describe("command line: good input", { timeout: 30_000 }, () => {
  it("prints the default-seed counts for 60, 80 and 107 mm", () => {
    const run = cli("--diameters", "60,80,107");
    expect(run.code).toBe(0);
    expect(run.err).toBe("");
    const counts = [...run.out.matchAll(/^\s*(\d+) mm \|.*\|\s*(\d+) \/ 120/gm)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(counts).toEqual([
      [60, 10],
      [80, 90],
      [107, 109],
    ]);
  });

  it("runs the five default widths when given no arguments", () => {
    const run = cli();
    expect(run.code).toBe(0);
    expect([...run.out.matchAll(/^\s*(\d+) mm \|/gm)].map((m) => Number(m[1]))).toEqual([60, 70, 80, 90, 104]);
  });

  it("gives every mug the same tilt allowance with --mode equal-tilt", () => {
    const run = cli("--mode", "equal-tilt", "--diameters", "60,77,107");
    expect(run.code).toBe(0);
    const rows = [...run.out.matchAll(/^\s*(\d+) mm \|[^|]*\|\s*([\d.]+) mm \|.*\|\s*(\d+) \/ 120/gm)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
    expect(rows).toEqual([
      [60, 7.5, 52],
      [77, 9.6, 94],
      [107, 13.4, 17],
    ]);
  });

  it("prints help and exits 0", () => {
    const run = cli("--help");
    expect(run.code).toBe(0);
    expect(run.out).toMatch(/--diameters/);
  });
});

describe("command line: fills too shallow for the model", { timeout: 30_000 }, () => {
  it("warns when the coffee would have to uncover the mug floor to reach the rim", () => {
    const run = cli("--diameters", "104", "--volume", "60");
    expect(run.code).toBe(0);
    expect(run.out).toMatch(/104 mm \|\s+7\.1 mm \| 10\.0 mm/);
    expect(run.err).toMatch(/warning: 104 mm: 7\.1 mm of coffee under 10\.0 mm of room\. On 120 of 120 walks/);
  });

  it("stays quiet for the default 300 ml", () => {
    const run = cli("--diameters", "60,107");
    expect(run.err).toBe("");
  });

  it("warns in a sweep too", () => {
    const run = cli("--sweep", "--volume", "60");
    expect(run.code).toBe(0);
    expect(run.err).toMatch(/warning: 20 widths between 88 and 107 mm/);
  });
});

describe("command line: spread across seeds", { timeout: 60_000 }, () => {
  it("prints the fewest, median and most spills over 5 seeds", () => {
    const run = cli("--diameters", "60,107", "--seed", "1", "--seeds", "5");
    expect(run.code).toBe(0);
    expect(run.err).toBe("");
    const single = (seed: number) =>
      [...cli("--diameters", "60,107", "--seed", String(seed)).out.matchAll(/\|\s*(\d+) \/ 120/g)].map((m) => Number(m[1]));
    const perSeed = [1, 2, 3, 4, 5].map(single);
    for (const [column, width] of [[0, 60], [1, 107]] as const) {
      const sorted = perSeed.map((row) => row[column]).sort((a, b) => a - b);
      const total = sorted.reduce((a, b) => a + b, 0);
      const row = new RegExp(`^\\s*${width} mm \\|\\s*${sorted[0]} \\|\\s*${sorted[2]} \\|\\s*${sorted[4]} \\| ${total} / 600$`, "m");
      expect(run.out).toMatch(row);
    }
    const more = perSeed.filter((row) => row[1] > row[0]).length;
    expect(run.out).toContain(`107 mm spilled more than 60 mm on ${more} of 5 seeds`);
  });
});
