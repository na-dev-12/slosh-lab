import { expect, test } from "@playwright/test";
import path from "node:path";

const SHOT_DIR = process.env.SLOSH_SHOT_DIR ?? "";

for (const vp of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test.describe(`Slosh Lab (${vp.name} ${vp.width}x${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("all four views, the fluid presets, the three geometry modes, labels, no sideways scroll, no console errors", async ({ page }) => {
      const consoleErrors: string[] = [];
      const failedRequests: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => consoleErrors.push(err.message));
      page.on("requestfailed", (req) => failedRequests.push(`${req.method()} ${req.url()}`));

      await page.goto("/");
      await expect(page.getByText("Slosh Lab")).toBeVisible();
      await expect(page.getByText(/90mm: \d+\/120/)).toBeVisible();
      await expect(page.getByText(/70mm: \d+\/120/)).toBeVisible();
      await page.waitForTimeout(300);

      if (SHOT_DIR) {
        await page.screenshot({ path: path.join(SHOT_DIR, `${vp.name}-simulation-coffee.png`) });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);

      // Restart during playback goes back to 0 s. Playback runs at half speed, so the walk cannot be
      // further along than half the time since the click, however slow the machine is.
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await page.waitForTimeout(200);
      const restartClickedAt = Date.now();
      await page.getByRole("button", { name: "Restart walk", exact: true }).click();
      await page.waitForTimeout(150);
      const timeAfterRestart = await page.locator(".time").textContent();
      const secondsSinceClick = (Date.now() - restartClickedAt) / 1000;
      const secs = Number((timeAfterRestart ?? "9").split("/")[0].trim());
      expect(secs).toBeLessThanOrEqual(0.5 * secondsSinceClick + 0.05);
      await page.getByRole("button", { name: "Pause", exact: true }).click();

      // Latte preset
      await page.getByRole("button", { name: "Latte", exact: true }).click();
      await expect(page.getByRole("button", { name: "Latte", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("70mm: 0/120")).toBeVisible();
      await page.waitForTimeout(300);
      if (SHOT_DIR && vp.name === "desktop") {
        await page.screenshot({ path: path.join(SHOT_DIR, `desktop-simulation-latte.png`) });
      }
      await page.getByRole("button", { name: "Coffee", exact: true }).click();
      await expect(page.getByRole("button", { name: "Coffee", exact: true })).toHaveAttribute("aria-pressed", "true");

      // 2D cross section
      await page.getByRole("button", { name: "Section", exact: true }).click();
      await expect(page.getByRole("button", { name: "Section", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("svg[aria-label*='Bessel J1 cross section']").first()).toBeVisible();
      await page.waitForTimeout(300);
      if (SHOT_DIR && vp.name === "desktop") {
        await page.screenshot({ path: path.join(SHOT_DIR, `desktop-simulation-section.png`) });
      }
      await page.getByRole("button", { name: "3D", exact: true }).click();

      // Geometry modes: equal gap, fixed height, equal tilt, and back
      await page.getByRole("button", { name: /Equal 10 mm Gap/i }).click();
      await expect(page.getByRole("button", { name: /Fixed 118 mm Height/i })).toBeVisible();
      await page.getByRole("button", { name: /Fixed 118 mm Height/i }).click();
      await expect(page.getByRole("button", { name: /Equal Tilt \(10 mm at 80 mm\)/i })).toBeVisible();
      await expect(page.getByText("90mm: 63/120")).toBeVisible();
      await expect(page.getByText("70mm: 82/120")).toBeVisible();
      await page.getByRole("button", { name: /Equal Tilt \(10 mm at 80 mm\)/i }).click();
      await expect(page.getByRole("button", { name: /Equal 10 mm Gap/i })).toBeVisible();
      await expect(page.getByText("90mm: 90/120")).toBeVisible();

      // Tab 2: 48 Widths
      await page.getByRole("button", { name: "48 Widths" }).click();
      await expect(page.getByText("Spills across 48 cylindrical mug widths")).toBeVisible();
      await expect(page.getByRole("button", { name: "Section", exact: true })).toHaveCount(0);
      const officeBtn = page.getByRole("button", { name: "11oz Office Mug (80 mm)", exact: true });
      await expect(officeBtn).toBeVisible();
      await officeBtn.click();
      await expect(officeBtn).toHaveAttribute("aria-pressed", "true");
      await page.waitForTimeout(300);
      if (SHOT_DIR) {
        await page.screenshot({ path: path.join(SHOT_DIR, `${vp.name}-48-widths.png`) });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);

      // Tab 3: Resonance
      await page.getByRole("button", { name: "Resonance" }).click();
      await expect(page.getByText("Why the mug width matters")).toBeVisible();
      await expect(page.getByText("● Latte Foam (ζ=0.18)")).toBeVisible();
      await page.waitForTimeout(300);
      if (SHOT_DIR) {
        await page.screenshot({ path: path.join(SHOT_DIR, `${vp.name}-resonance.png`) });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);

      // Tab 4: 120 Walks, with a label on every walk button
      await page.getByRole("button", { name: "120 Walks" }).click();
      const walk10 = page.locator(".trips button").nth(9);
      expect(await walk10.getAttribute("aria-label")).toMatch(/^Walk 10: /);
      const walk120 = page.locator(".trips button").nth(119);
      expect(await walk120.getAttribute("aria-label")).toMatch(/^Walk 120: /);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);

      // Controls dialog
      await page.getByRole("button", { name: "Controls" }).click();
      await expect(page.getByText("Simulation Controls")).toBeVisible();
      await page.getByRole("button", { name: "Close controls" }).click();

      // The least coffee with the most room is too shallow for the model in the widest mugs
      await expect(page.getByText(/Too shallow for the model/)).toHaveCount(0);
      await page.getByRole("button", { name: "Controls" }).click();
      await page.getByLabel(/Rim gap/).press("End");
      await page.getByLabel(/Coffee volume/).press("Home");
      await page.getByRole("button", { name: /Apply/ }).click();
      await page.getByRole("button", { name: "48 Widths" }).click();
      await expect(page.getByText("Too shallow for the model at 2 widths between 106 and 107 mm")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);

      expect(consoleErrors).toEqual([]);
      expect(failedRequests).toEqual([]);
    });
  });
}
