import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PAGES = ["README.md", "docs/physics.md", "docs/usage.md"];

interface Example {
  page: string;
  args: string[];
  shown: string;
}

/**
 * Every place a page shows a command with the output under it:
 * a bash block holding one `npm run cli -- ...` line followed by a text block,
 * or a text block whose first line is `$ npm run cli -- ...`.
 */
function examples(page: string): Example[] {
  const text = fs.readFileSync(path.join(ROOT, page), "utf-8");
  const found: Example[] = [];
  const pair = /```bash\nnpm run cli -- ([^\n]+)\n```\n\n```text\n([\s\S]*?)```/g;
  const inline = /```text\n\$ npm run cli -- ([^\n]+)\n([\s\S]*?)```/g;
  for (const pattern of [pair, inline]) {
    for (const match of text.matchAll(pattern)) {
      found.push({ page, args: match[1].trim().split(/\s+/), shown: match[2] });
    }
  }
  return found;
}

const all = PAGES.flatMap(examples);
// A run over 100 seeds takes about half a minute, too slow for this suite.
const quick = all.filter((example) => !example.args.includes("--seeds"));

describe("the pages show what the command line prints", { timeout: 60_000 }, () => {
  it("finds the examples", () => {
    expect(all.length).toBeGreaterThanOrEqual(5);
    expect(quick.some((example) => example.page === "README.md")).toBe(true);
  });

  for (const example of quick) {
    it(`${example.page}: npm run cli -- ${example.args.join(" ")}`, () => {
      const run = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", ...example.args], { cwd: ROOT, encoding: "utf-8" });
      expect(run.stdout + run.stderr).toBe(example.shown);
    });
  }
});
