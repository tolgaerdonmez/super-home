// The settings with a larger interface size, and with a list open. For the eye.
import path from "node:path";
import { expect, test } from "../.forge/tests/support/desk.ts";
import fs from "node:fs";
const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods/superagents"), LOOK = path.join(HOME, "tmp/t3-plugins/look");
for (const scheme of ["light", "dark"] as const) test.describe(scheme, () => {
  test.use({ mods: [], thread: "alpha", colorScheme: scheme, surface: "browser" });
  test("larger, with a list open", async ({ t3, desk, page }) => {
    fs.mkdirSync(path.join(desk.home, "agents/x"), { recursive: true });
    desk.data("superagents", "settings.json", { home: desk.home });
    fs.cpSync(OWN, path.join(desk.own, "superagents"), { recursive: true });
    await t3.openMenus();
    await page.getByRole("button", { name: "Customize…" }).click();
    const box = page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe"), chip = box.getByRole("button", { name: "State", exact: true });
    await expect(chip).toBeVisible();
    const before = (await chip.boundingBox())!.height;
    await box.getByLabel("Show State as").click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(LOOK, `list-open-${scheme}.png`) });
    await page.keyboard.press("Escape");
    // Escape closed the list only; the settings stay.
    await expect(box.locator("select:open")).toHaveCount(0);
    await expect(chip).toBeVisible();
    await page.evaluate(() => { document.documentElement.style.fontSize = "20px"; });
    await expect.poll(async () => (await chip.boundingBox())!.height).toBeGreaterThan(before * 1.15);
    await page.waitForTimeout(300);
    expect(await box.locator("html").evaluate((html) => html.scrollWidth - html.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: path.join(LOOK, `larger-${scheme}.png`) });
  });
});
