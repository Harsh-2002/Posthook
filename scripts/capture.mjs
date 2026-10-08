import { chromium, webkit, devices, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
await mkdir(".impeccable/review", { recursive: true });
expect.configure({ timeout: 60000 });
const origin = process.env.POSTHOOK_TEST_URL || "http://localhost:4000";
for (const [name, engine, options] of [
  ["desktop", chromium, { viewport: { width: 1440, height: 1000 } }],
  ["mobile", webkit, { ...devices["iPhone 13"] }],
  ["android", chromium, { ...devices["Pixel 7"] }],
  [
    "desktop-dark",
    chromium,
    { viewport: { width: 1440, height: 1000 }, colorScheme: "dark" },
  ],
].filter(
  ([name]) =>
    !process.env.POSTHOOK_CAPTURE_NAMES ||
    process.env.POSTHOOK_CAPTURE_NAMES.split(",").includes(name),
)) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    await page.addInitScript(() => {
      const send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (...args) {
        this.addEventListener("load", () => {
          try {
            const data = JSON.parse(this.responseText);
            if (data.deleteCapability) window.__captureShare = data;
          } catch {}
        });
        return send.apply(this, args);
      };
    });
    await page.goto(origin, { timeout: 120000, waitUntil: "domcontentloaded" });
    await page.locator("h1").waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (!process.env.POSTHOOK_EDITOR_ONLY)
      await page.screenshot({
        path: `.impeccable/review/${name}.png`,
        fullPage: true,
      });
    await page
      .getByLabel("Choose a file to share")
      .setInputFiles("artifacts/media/image.png");
    await expect
      .poll(() =>
        page.locator(".image-preview img").evaluate((e) => e.naturalWidth),
      )
      .toBeGreaterThan(0);
    if (!process.env.POSTHOOK_EDITOR_ONLY)
      await page.screenshot({
        path: `.impeccable/review/${name}-selected.png`,
        fullPage: true,
      });
    await page.getByRole("button", { name: "Edit image", exact: true }).click();
    await expect(page.getByLabel("Image annotation canvas")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save changes", exact: true }),
    ).toBeEnabled();
    if (name === "mobile") {
      await expect(
        page.getByRole("button", { name: "Save changes", exact: true }),
      ).toHaveCSS("background-color", "rgb(23, 23, 23)");
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
    }
    await page.screenshot({
      path: `.impeccable/review/${name}-editor.png`,
      animations: "disabled",
      fullPage: true,
    });
    if (process.env.POSTHOOK_EDITOR_ONLY) {
      console.log(
        name,
        await page
          .getByRole("button", { name: "Save changes", exact: true })
          .evaluate((e) => ({
            disabled: e.disabled,
            background: getComputedStyle(e).backgroundColor,
            color: getComputedStyle(e).color,
            overflow: document.documentElement.scrollWidth > innerWidth,
          })),
      );
      continue;
    }
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    let share;
    try {
      await page
        .getByRole("button", { name: "Share file", exact: true })
        .click();
      await expect
        .poll(() => page.evaluate(() => !!window.__captureShare))
        .toBeTruthy();
      share = await page.evaluate(() => window.__captureShare);
      await expect(page.locator("#share-url")).toHaveValue(share.previewUrl);
      await expect
        .poll(() =>
          page.locator(".image-preview img").evaluate((e) => e.naturalWidth),
        )
        .toBeGreaterThan(0);
      await page.screenshot({
        path: `.impeccable/review/${name}-shared.png`,
        fullPage: true,
      });
      console.log(
        name,
        await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > innerWidth,
          width: innerWidth,
          pageHeight: document.documentElement.scrollHeight,
          viewportHeight: innerHeight,
        })),
      );
    } finally {
      if (share)
        await fetch(`https://posthook.dev/api/shares/${share.token}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${share.deleteCapability}` },
        });
    }
  } finally {
    await browser.close();
  }
}
