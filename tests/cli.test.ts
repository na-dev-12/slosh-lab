import { describe, expect, it } from "vitest";
import { cli } from "./run-cli";

describe("command line: bad input is refused", () => {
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
    ["more seeds than are left before the largest seed", ["--seed", "4294967295", "--seeds", "2"], /--seeds must be a whole number from 1 to 1,/],
    ["a CSV file in a folder that does not exist", ["--sweep", "--csv", "no-such-folder/out.csv"], /cannot write the CSV file/],
  ];
  for (const [name, args, message] of cases) {
    it(name, async () => {
      const run = await cli(...args);
      expect(run.err).toMatch(message);
      expect(run.out).toBe("");
      expect(run.code).toBe(1);
    });
  }
});

describe("command line: good input", () => {
  it("prints the default-seed counts for 60, 80 and 107 mm", async () => {
    const run = await cli("--diameters", "60,80,107");
    expect(run.code).toBe(0);
    expect(run.err).toBe("");
    const counts = [...run.out.matchAll(/^\s*(\d+) mm \|.*\|\s*(\d+) \/ 120/gm)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(counts).toEqual([
      [60, 10],
      [80, 90],
      [107, 109],
    ]);
  });

  it("runs the five default widths when given no arguments", async () => {
    const run = await cli();
    expect(run.code).toBe(0);
    expect([...run.out.matchAll(/^\s*(\d+) mm \|/gm)].map((m) => Number(m[1]))).toEqual([60, 70, 80, 90, 104]);
  });

  it("gives every mug the same tilt allowance with --mode equal-tilt", async () => {
    const run = await cli("--mode", "equal-tilt", "--diameters", "60,77,107");
    expect(run.code).toBe(0);
    const rows = [...run.out.matchAll(/^\s*(\d+) mm \|[^|]*\|\s*([\d.]+) mm \|.*\|\s*(\d+) \/ 120/gm)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
    expect(rows).toEqual([
      [60, 7.5, 52],
      [77, 9.6, 94],
      [107, 13.4, 17],
    ]);
  });

  it("prints help and exits 0", async () => {
    const run = await cli("--help");
    expect(run.code).toBe(0);
    expect(run.out).toMatch(/--diameters/);
  });
});

describe("command line: each option changes the run", () => {
  const counts = async (...args: string[]) => [...(await cli(...args)).out.matchAll(/\|\s*(\d+) \/ 120/g)].map((m) => Number(m[1]));

  it("--strength 160 is hand strength 1.0, where the 60 mm mug spills on 54 walks", async () => {
    expect(await counts("--diameters", "60", "--strength", "160")).toEqual([54]);
  });

  it("--pace 110 speeds up the steps", async () => {
    expect(await counts("--diameters", "60,80,107", "--pace", "110")).toEqual([55, 84, 112]);
  });

  it("--gravity-only lowers the slosh rate", async () => {
    const run = await cli("--diameters", "60,80,107", "--gravity-only");
    expect(run.out).toMatch(/60 mm \|.*\|\s+3\.905 Hz \|\s+11 \/ 120/);
    expect(run.out).toMatch(/80 mm \|.*\|\s+3\.368 Hz \|\s+88 \/ 120/);
  });

  it("--volume and --gap set the depth and the room", async () => {
    const run = await cli("--diameters", "60,107", "--volume", "250", "--gap", "12");
    expect(run.out).toMatch(/60 mm \|\s+88\.4 mm \| 12\.0 mm \|.*\|\s+3 \/ 120/);
    expect(run.out).toMatch(/107 mm \|\s+27\.8 mm \| 12\.0 mm \|.*\|\s+55 \/ 120/);
  });

  it("--mode fixed-height leaves only the 60 mm mug spilling", async () => {
    const run = await cli("--sweep", "--mode", "fixed-height");
    expect(run.out).toMatch(/Fewest spills: 0 \/ 120 at 61 mm \(3\.91 Hz\) and 46 other widths/);
    expect(run.out).toMatch(/Most spills:\s+3 \/ 120 at 60 mm/);
  });
});

describe("command line: fills too shallow for the model", () => {
  it("warns when the coffee would have to uncover the mug floor to reach the rim", async () => {
    const run = await cli("--diameters", "104", "--volume", "60");
    expect(run.code).toBe(0);
    expect(run.out).toMatch(/104 mm \|\s+7\.1 mm \| 10\.0 mm/);
    expect(run.err).toMatch(/warning: 104 mm: 7\.1 mm of coffee under 10\.0 mm of room\. On 120 of 120 walks/);
  });

  it("stays quiet for the default 300 ml", async () => {
    const run = await cli("--diameters", "60,107");
    expect(run.err).toBe("");
  });

  it("warns in a sweep too", async () => {
    const run = await cli("--sweep", "--volume", "60");
    expect(run.code).toBe(0);
    expect(run.err).toMatch(/warning: 20 widths between 88 and 107 mm/);
  });
});

describe("command line: spread across seeds", () => {
  it("prints the fewest, median and most spills over 5 seeds", async () => {
    const run = await cli("--diameters", "60,107", "--seed", "1", "--seeds", "5");
    expect(run.code).toBe(0);
    expect(run.err).toBe("");
    const single = async (seed: number) =>
      [...(await cli("--diameters", "60,107", "--seed", String(seed))).out.matchAll(/\|\s*(\d+) \/ 120/g)].map((m) => Number(m[1]));
    const perSeed = await Promise.all([1, 2, 3, 4, 5].map(single));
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
