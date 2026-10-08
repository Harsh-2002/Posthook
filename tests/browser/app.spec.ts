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
  await expect(page.getByLabel("Color theme")).toHaveCount(0);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass("dark");
  await page.emulateMedia({ colorScheme: "light" });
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
  await page.locator(".share-studio").evaluate((el) => {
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
  if (test.info().project.name !== "desktop") {
    const editor = await page.getByRole("dialog").boundingBox();
    const viewport = page.viewportSize()!;
    expect(editor!.width).toBe(viewport.width);
    expect(editor!.height).toBe(viewport.height);
  }
  const save = page.getByRole("button", { name: "Save changes", exact: true });
  await expect(save).toBeEnabled();
  const saveColor = await save.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  expect(saveColor).toBe("rgb(23, 23, 23)");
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
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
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

test("continuous sharing keeps previous links, queues busy pastes, and displays one preview URL", async ({
  page,
}) => {
  let serial = 0;
  let finishFirst!: () => void;
  const gate = new Promise<void>((resolve) => {
    finishFirst = resolve;
  });
  await page.route("**/api/upload?**", async (route) => {
    serial++;
    const id = `file${serial}`;
    const filename = new URL(route.request().url()).searchParams.get(
      "filename",
    )!;
    if (serial === 1) await gate;
    await route.fulfill({
      status: 201,
      json: {
        id,
        token: id,
        filename,
        contentType: "text/plain",
        size: 10,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
        previewKind: "text",
        previewUrl: `https://posthook.dev/s/${id}`,
        rawUrl: `https://posthook.dev/f/${id}`,
        deleteCapability: `private${id}`,
        markdown: "markdown",
        aiPrompts: { inspect: "inspect", debug: "debug", review: "review" },
      },
    });
  });
  await page.route("**/f/**", (route) =>
    route.fulfill({ body: "safe text", contentType: "text/plain" }),
  );
  await page.route("**/api/shares/**", (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto("/");
  await page.getByLabel("Choose a file to share").setInputFiles(text);
  await page.getByRole("button", { name: "Share file", exact: true }).click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(["second"], "second.txt", { type: "text/plain" }));
    document.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.getByRole("status")).toContainText("queued");
  finishFirst();
  await expect(page.locator("#share-url")).toHaveValue(
    "https://posthook.dev/s/file1",
  );
  await expect(
    page.locator("#raw-url, #preview-url, .result-panel, .status-pill"),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Next file", exact: true }).click();
  await expect(page.locator(".selected-file")).toContainText("second.txt");
  await page.getByRole("button", { name: "Share file", exact: true }).click();
  await expect(page.locator("#share-url")).toHaveValue(
    "https://posthook.dev/s/file2",
  );
  await expect(page.getByText("2 shares this session")).toBeVisible();
  await page.getByRole("combobox", { name: "Shares this session" }).click();
  await page.getByRole("option", { name: "example.log", exact: true }).click();
  await expect(page.locator("#share-url")).toHaveValue(
    "https://posthook.dev/s/file1",
  );
  await page.getByRole("button", { name: "Delete share", exact: true }).click();
  await expect(page.getByText("Share deleted.", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Shares this session" }),
  ).toBeVisible();
});
