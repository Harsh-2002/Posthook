import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
const output = await build({
  entryPoints: ["worker/index.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2023",
});
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: "posthook",
        modules: true,
        script: output.outputFiles[0].text,
        compatibilityDate: "2026-10-08",
        r2Buckets: ["FILES"],
        bindings: {
          TOKEN_SECRET: "local-only-secret-for-test-1234567890",
          R2_ACCOUNT_ID: "local",
          R2_ACCESS_KEY_ID: "local",
          R2_SECRET_ACCESS_KEY: "local",
          PUBLIC_ORIGIN: "https://posthook.dev",
          ALLOW_TEST_TTL: "local-only",
        },
      },
    ],
  }),
);
const dir = await mkdtemp(tmpdir() + "/posthook-cli-");
try {
  const samples = [
    ["image.png", Buffer.from("89504e470d0a1a0a", "hex"), "image"],
    ["audio.wav", Buffer.from("RIFF0000WAVE0000"), "audio"],
    ["video.mp4", Buffer.from("\0\0\0\x18ftypisom00000000"), "video"],
    ["report.pdf", Buffer.from("%PDF-1.4\n"), "document"],
    ["source.ts", Buffer.from("const x=42"), "code"],
    ["output.log", Buffer.from("hello"), "text"],
    ["archive.zip", Buffer.from("504b050600", "hex"), "archive"],
    ["anything.bin", Buffer.from([0, 1, 254, 255]), "binary"],
    ["unsafe.html", Buffer.from("<script>alert(1)</script>"), "binary"],
    ["unsafe.svg", Buffer.from('<svg onload="alert(1)"/>'), "binary"],
  ];
  const bucket = await mf.getR2Bucket("FILES");
  for (const [name, bytes, kind] of samples) {
    const response = await mf.dispatchFetch(
      `http://localhost/api/upload?filename=${name}`,
      { method: "POST", body: bytes },
    );
    assert.equal(response.status, 201);
    const data = await response.json();
    assert.equal(data.previewKind, kind);
    assert.equal((await bucket.head("files/" + data.id)).size, bytes.length);
    const raw = await mf.dispatchFetch("http://localhost/f/" + data.token, {
      redirect: "manual",
    });
    assert.equal(raw.status, 302);
    assert.equal(await raw.text(), "");
    assert.equal(
      new URL(raw.headers.get("location")).hostname,
      "local.r2.cloudflarestorage.com",
    );
    assert.equal(
      (
        await mf.dispatchFetch("http://localhost/f/" + data.token, {
          method: "HEAD",
          redirect: "manual",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await mf.dispatchFetch("http://localhost/api/shares/" + data.token, {
          method: "DELETE",
          headers: { Authorization: "Bearer " + data.deleteCapability },
        })
      ).status,
      204,
    );
    assert.equal(
      (
        await mf.dispatchFetch("http://localhost/f/" + data.token, {
          redirect: "manual",
        })
      ).status,
      404,
    );
  }
  for (const size of [10485760, 10485761]) {
    const response = await mf.dispatchFetch(
      "http://localhost/api/upload?filename=limit.bin",
      { method: "POST", body: new Uint8Array(size) },
    );
    assert.equal(response.status, size === 10485760 ? 201 : 413);
  }
  const exp = await (
    await mf.dispatchFetch(
      "http://localhost/api/upload?filename=expiry.txt&ttl=1s",
      { method: "POST", body: "expiry" },
    )
  ).json();
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(
    (
      await mf.dispatchFetch("http://localhost/f/" + exp.token, {
        redirect: "manual",
      })
    ).status,
    404,
  );
  const endpoint = String(await mf.ready);
  const cli = await new Promise((resolve, reject) => {
    const p = spawn(
      process.execPath,
      ["cli/index.mjs", "-", "--filename", "pipe.log", "--json"],
      {
        env: {
          ...process.env,
          POSTHOOK_ENDPOINT: endpoint,
          POSTHOOK_CONFIG_HOME: dir,
        },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let out = "",
      err = "";
    p.stdout.on("data", (x) => (out += x));
    p.stderr.on("data", (x) => (err += x));
    p.on("error", reject);
    p.on("close", (code) =>
      code === 0 ? resolve(JSON.parse(out)) : reject(Error(err)),
    );
    p.stdin.end("piped output");
  });
  assert.ok(cli.rawUrl && cli.previewUrl);
  await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ["cli/index.mjs", "delete", cli.token], {
      env: {
        ...process.env,
        POSTHOOK_ENDPOINT: endpoint,
        POSTHOOK_CONFIG_HOME: dir,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    p.on("error", reject);
    p.on("close", (code) =>
      code === 0 ? resolve() : reject(Error("CLI deletion failed")),
    );
  });
  console.log(
    "PASS: workerd/R2 categories, strict cap, HEAD, redirects, manual deletion, expiry, CLI pipe and delete",
  );
} finally {
  await mf.dispose();
  await rm(dir, { recursive: true, force: true });
}
