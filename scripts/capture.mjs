import { chromium, webkit, devices } from "@playwright/test";
import { mkdir } from "node:fs/promises";
await mkdir(".impeccable/review", { recursive: true });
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
]) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    await page.goto(origin, { timeout: 120000, waitUntil: "domcontentloaded" });
    await page.locator("h1").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `.impeccable/review/${name}.png`,
      fullPage: true,
    });
    console.log(
      name,
      await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        width: innerWidth,
      })),
    );
  } finally {
    await browser.close();
  }
}
