import { expect, test } from "@playwright/test";
import path from "node:path";

const SHOT_DIR = process.env.SLOSH_SHOT_DIR ?? "";

for (const vp of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test.describe(`Slosh Lab (${vp.name} ${vp.width}x${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("verifies all 4 views, foam damping, fixed-height toggle, a11y labels, and zero overflow/errors", async ({ page }) => {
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

      // Test Restart walk works cleanly DURING active playback (must reset to ~0s, not snap back to 4s)
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await page.waitForTimeout(200);
      await page.getByRole("button", { name: "Restart walk", exact: true }).click();
      await page.waitForTimeout(150);
      const timeAfterRestart = await page.locator(".time").textContent();
      const secs = Number((timeAfterRestart ?? "9").split("/")[0].trim());
      expect(secs).toBeLessThan(1.2);
      await page.getByRole("button", { name: "Pause", exact: true }).click();

      // Test Sauret foam damping live (Latte)
      await page.getByRole("button", { name: "Latte", exact: true }).click();
      await expect(page.getByRole("button", { name: "Latte", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("70mm: 0/120")).toBeVisible();
      await page.waitForTimeout(300);
      if (SHOT_DIR && vp.name === "desktop") {
        await page.screenshot({ path: path.join(SHOT_DIR, `desktop-simulation-latte.png`) });
      }
      await page.getByRole("button", { name: "Coffee", exact: true }).click();
      await expect(page.getByRole("button", { name: "Coffee", exact: true })).toHaveAttribute("aria-pressed", "true");

      // Test 2D Bessel cross section view
      await page.getByRole("button", { name: "Section", exact: true }).click();
      await expect(page.getByRole("button", { name: "Section", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("svg[aria-label*='Bessel J1 cross section']").first()).toBeVisible();
      await page.waitForTimeout(300);
      if (SHOT_DIR && vp.name === "desktop") {
        await page.screenshot({ path: path.join(SHOT_DIR, `desktop-simulation-section.png`) });
      }
      await page.getByRole("button", { name: "3D", exact: true }).click();

      // Test Equal Gap vs Fixed Height toggle
      await page.getByRole("button", { name: /Equal 10 mm Gap/i }).click();
      await expect(page.getByRole("button", { name: /Fixed 118 mm Height/i })).toBeVisible();
      await page.getByRole("button", { name: /Fixed 118 mm Height/i }).click();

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
      await expect(page.getByText("Fluid Resonance & Foam Damping Physics")).toBeVisible();
      await expect(page.getByText("● Latte Foam (ζ=0.18)")).toBeVisible();
      await page.waitForTimeout(300);
      if (SHOT_DIR) {
        await page.screenshot({ path: path.join(SHOT_DIR, `${vp.name}-resonance.png`) });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);

      // Tab 4: 120 Walks — verify accessible labels on walks 10..120
      await page.getByRole("button", { name: "120 Walks" }).click();
      const walk10 = page.locator(".trips button").nth(9);
      expect(await walk10.getAttribute("aria-label")).toMatch(/^Walk 10 — /);
      const walk120 = page.locator(".trips button").nth(119);
      expect(await walk120.getAttribute("aria-label")).toMatch(/^Walk 120 — /);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);

      // Controls dialog
      await page.getByRole("button", { name: "Controls" }).click();
      await expect(page.getByText("Simulation Controls")).toBeVisible();
      await page.getByRole("button", { name: "Close controls" }).click();

      expect(consoleErrors).toEqual([]);
      expect(failedRequests).toEqual([]);
    });
  });
}
