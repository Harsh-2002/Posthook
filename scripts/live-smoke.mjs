import assert from "node:assert/strict";
import { writeFile, readFile, mkdir } from "node:fs/promises";
const origin = process.env.POSTHOOK_TEST_URL || "https://posthook.dev";
export const encoder = new TextEncoder();
const fixtures = [
  [
    "image.png",
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8R8AAAAASUVORK5CYII=",
      "base64",
    ),
    "image",
  ],
  ["audio.wav", Buffer.from("RIFF0000WAVE0000"), "audio"],
  ["video.mp4", Buffer.from("\0\0\0\x18ftypisom00000000"), "video"],
  ["report.pdf", Buffer.from("%PDF-1.4\n"), "document"],
  ["file.docx", Buffer.from("504b030400", "hex"), "document"],
  ["source.py", Buffer.from('print("test")'), "code"],
  ["data.json", Buffer.from('{"test":true}'), "text"],
  ["output.log", Buffer.from("test output"), "text"],
  ["file.zip", Buffer.from("504b050600", "hex"), "archive"],
  ["anything.bin", Buffer.from([0, 255, 1, 2]), "binary"],
  ["active.html", Buffer.from("<script>alert(1)</script>"), "binary"],
  ["active.svg", Buffer.from('<svg onload="alert(1)"/>'), "binary"],
  ["limit.bin", new Uint8Array(10485760), "binary"],
];
const shares = [];
const results = [];
async function upload(name, bytes) {
  const response = await fetch(
    `${origin}/api/upload?filename=${name}&ttl=15m`,
    { method: "POST", body: bytes },
  );
  assert.equal(
    response.status,
    201,
    `${name}: ${response.status} ${response.status === 201 ? "" : await response.text()}`,
  );
  const data = await response.json();
  shares.push(data);
  return data;
}
try {
  assert.equal((await fetch(origin + "/api/health")).status, 200);
  assert.equal((await fetch(origin + "/api/openapi.json")).status, 200);
  for (const [name, bytes, kind] of fixtures) {
    const data = await upload(name, bytes);
    assert.equal(data.previewKind, kind);
    const meta = await fetch(`${origin}/api/shares/${data.token}`);
    assert.equal(meta.status, 200);
    assert.equal((await meta.json()).deleteCapability, undefined);
    const head = await fetch(data.rawUrl, {
      method: "HEAD",
      redirect: "manual",
    });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(bytes.length));
    const raw = await fetch(data.rawUrl, { redirect: "manual" });
    assert.equal(raw.status, 302);
    assert.equal(await raw.text(), "");
    const location = raw.headers.get("location"),
      url = new URL(location);
    assert.match(url.hostname, /\.r2\.cloudflarestorage\.com$/);
    const start = Date.parse(
      url.searchParams
        .get("X-Amz-Date")
        .replace(
          /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
          "$1-$2-$3T$4:$5:$6Z",
        ),
    );
    assert.ok(
      start + Number(url.searchParams.get("X-Amz-Expires")) * 1000 <=
        Date.parse(data.expiresAt),
    );
    const file = await fetch(location);
    assert.equal(file.status, 200);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(bytes));
    assert.match(file.headers.get("cache-control"), /no-store/);
    if (["active.html", "active.svg", "source.py"].includes(name)) {
      assert.match(file.headers.get("content-disposition"), /^attachment/);
      assert.equal(
        file.headers.get("content-type"),
        "application/octet-stream",
      );
    }
    const range = await fetch(location, { headers: { Range: "bytes=0-0" } });
    assert.equal(range.status, 206);
    assert.equal((await range.arrayBuffer()).byteLength, 1);
    const download = await fetch(data.rawUrl + "?download=1", {
      redirect: "manual",
    });
    assert.match(
      (await fetch(download.headers.get("location"))).headers.get(
        "content-disposition",
      ),
      /^attachment/,
    );
    assert.equal(
      (await fetch(`${origin}/api/shares/${data.token}`, { method: "DELETE" }))
        .status,
      403,
    );
    assert.equal(
      (
        await fetch(`${origin}/api/shares/${data.token}`, {
          method: "DELETE",
          headers: { Authorization: "Bearer " + data.deleteCapability },
        })
      ).status,
      204,
    );
    assert.equal(
      (await fetch(data.rawUrl, { redirect: "manual" })).status,
      404,
    );
    assert.equal((await fetch(location)).status, 404);
    results.push({
      filename: name,
      upload: true,
      directR2: true,
      range: true,
      delete: true,
    });
    console.log("PASS", name);
  }
  const large = await fetch(origin + "/api/upload?filename=too-large.bin", {
    method: "POST",
    body: new Uint8Array(10485761),
  });
  assert.equal(large.status, 413);
  const empty = await fetch(origin + "/api/upload?filename=empty.bin", {
    method: "POST",
    body: "",
  });
  assert.equal(empty.status, 400);
  assert.equal(
    (await fetch(origin + "/f/invalid", { redirect: "manual" })).status,
    404,
  );
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    "artifacts/live-smoke.json",
    JSON.stringify(
      {
        origin,
        at: new Date().toISOString(),
        results,
        oversizeRejected: true,
        emptyRejected: true,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS live routes, binary delivery, cap, signatures, ranges and immediate deletion",
  );
} finally {
  for (const share of shares)
    await fetch(`${origin}/api/shares/${share.token}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer " + share.deleteCapability },
    }).catch(() => {});
}
