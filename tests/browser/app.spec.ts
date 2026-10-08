import { test, expect } from "@playwright/test";
const text = {
  name: "example.log",
  mimeType: "text/plain",
  buffer: Buffer.from("<script>untrusted()</script>\nhello world"),
};
test("file picker, safe text preview, themes, clipboard paste and drag/drop reset", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Share a file" }),
  ).toBeVisible();
  await expect(page.locator("header, footer")).toHaveCount(0);
  await expect(page.locator(".result-panel")).toHaveCount(0);
  const chooserPromise = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: "Click to choose a file", exact: true })
    .click();
  await (await chooserPromise).setFiles(text);
  await expect(page.locator("pre")).toContainText(
    "<script>untrusted()</script>",
  );
  await page.getByRole("button", { name: "dark theme", exact: true }).click();
  await expect(page.locator("html")).toHaveClass("dark");
  await page.getByRole("button", { name: "light theme", exact: true }).click();
  await expect(page.locator("html")).not.toHaveClass("dark");
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(["pasted"], "pasted.txt", { type: "text/plain" }),
    );
    document.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.locator(".selected-file")).toContainText("pasted.txt");
  await page.locator(".dropzone").evaluate((el) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(["dropped"], "dropped.txt", { type: "text/plain" }),
    );
    el.dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.locator(".selected-file")).toContainText("dropped.txt");
  await expect(page.locator("pre")).toContainText("dropped");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
test("annotation exports a flattened image and undo/redo work", async ({
  page,
}) => {
  await page.goto("/");
  const png = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 360;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#e5e7eb";
      ctx.fillRect(0, 0, 640, 360);
      return c.toDataURL().split(",")[1];
    }),
    "base64",
  );
  await page
    .getByLabel("Choose a file to share")
    .setInputFiles({ name: "image.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Edit image", exact: true }).click();
  const canvas = page.getByLabel("Image annotation canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw Error("No canvas");
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8);
  await page.mouse.up();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await canvas.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Apply annotations", exact: true })
    .click();
  await expect(page.locator(".selected-file")).toContainText(
    "image-annotated.png",
  );
});
test("expired share renders dedicated view without requesting file bytes", async ({
  page,
}) => {
  let raw = 0;
  await page.route("**/api/shares/**", (r) =>
    r.fulfill({ status: 404, json: { error: { code: "SHARE_UNAVAILABLE" } } }),
  );
  await page.route("**/f/**", (r) => {
    raw++;
    return r.abort();
  });
  await page.goto("/s/invalid");
  await expect(
    page.getByRole("heading", { name: "This link has run its course." }),
  ).toBeVisible();
  expect(raw).toBe(0);
});
