import { chromium, webkit, devices, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile, mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
expect.configure({ timeout: 60000 });
const run = promisify(execFile),
  origin = "https://posthook.dev",
  shares = [];
const agent = JSON.parse(
  (
    await run(process.execPath, [
      "cli/index.mjs",
      "artifacts/media/audio.wav",
      "--json",
    ])
  ).stdout,
);
shares.push(agent);
try {
  for (const [name, engine, options] of [
    [
      "desktop",
      chromium,
      {
        viewport: { width: 1440, height: 1000 },
        permissions: ["clipboard-read", "clipboard-write"],
      },
    ],
    ["iphone", webkit, { ...devices["iPhone 13"] }],
    ["android", chromium, { ...devices["Pixel 7"] }],
  ]) {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext(options),
        page = await context.newPage();
      page.setDefaultTimeout(60000);
      page.setDefaultNavigationTimeout(120000);
      await page.addInitScript(() => {
        const send = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.send = function (...args) {
          this.addEventListener("load", () => {
            try {
              const data = JSON.parse(this.responseText);
              if (data.deleteCapability) window.__testShare = data;
            } catch {}
          });
          return send.apply(this, args);
        };
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(agent.previewUrl);
      await expect(page.locator("audio")).toBeVisible();
      await expect
        .poll(() => page.locator("audio").evaluate((e) => e.readyState))
        .toBeGreaterThan(0);
      await page.goto(origin);
      await page
        .getByLabel("Choose a file to share")
        .setInputFiles("artifacts/media/image.png");
      await page
        .getByRole("button", { name: "Share file", exact: true })
        .click();
      await expect(page.locator("#share-url")).toBeVisible();
      const previewUrl = await page.locator("#share-url").inputValue();
      const share = await page.evaluate(() => window.__testShare);
      shares.push(share);
      await expect
        .poll(() =>
          page.locator(".image-preview img").evaluate((e) => e.naturalWidth),
        )
        .toBeGreaterThan(0);
      assert.match(share.rawUrl, /^https:\/\/posthook.dev\/f\//);
      if (name === "desktop") {
        for (let i = 0; i < 2; i++) {
          await page
            .getByRole("button", { name: "Copy link", exact: true })
            .click();
          assert.equal(
            await page.evaluate(() => navigator.clipboard.readText()),
            previewUrl,
          );
          await page.waitForTimeout(1700);
        }
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.screenshot({
        path: `.impeccable/review/result-${name}.png`,
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "Delete share", exact: true })
        .click();
      await expect(
        page.getByText("Share deleted.", { exact: true }),
      ).toBeVisible();
      assert.equal(
        (await fetch(share.rawUrl, { redirect: "manual" })).status,
        404,
      );
      assert.deepEqual(errors, []);
      console.log(
        "PASS live human upload → agent raw URL; agent upload → human playback:",
        name,
      );
    } finally {
      await browser.close();
    }
  }
  const media = await fetch(origin + "/api/upload?filename=video.mp4", {
    method: "POST",
    body: await readFile("artifacts/media/video.mp4"),
  });
  const video = await media.json();
  shares.push(video);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(60000);
    page.setDefaultNavigationTimeout(120000);
    await page.goto(video.previewUrl);
    await expect
      .poll(() => page.locator("video").evaluate((e) => e.readyState))
      .toBeGreaterThan(0);
    await page.locator("video").evaluate((e) => e.play());
    await expect
      .poll(() => page.locator("video").evaluate((e) => e.currentTime))
      .toBeGreaterThan(0);
    console.log("PASS native video playback directly from R2");
  } finally {
    await browser.close();
  }
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    "artifacts/live-browser.json",
    JSON.stringify(
      {
        at: new Date().toISOString(),
        devices: [
          "Desktop Chromium",
          "iPhone WebKit emulation",
          "Android Chromium emulation",
        ],
        humanUploadAgentDownload: true,
        agentUploadHumanPlayback: true,
        copyRepeated: true,
        videoPlayback: true,
      },
      null,
      2,
    ),
  );
} finally {
  for (const s of shares.filter((s) => s?.deleteCapability))
    await fetch(origin + "/api/shares/" + s.token, {
      method: "DELETE",
      headers: { Authorization: "Bearer " + s.deleteCapability },
    }).catch(() => {});
}
