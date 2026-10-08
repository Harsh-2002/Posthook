import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { tokenFor } from "../worker/security.ts";
import { signedGet } from "../worker/index.ts";
const secrets = JSON.parse(
  await readFile(process.env.POSTHOOK_SECRETS_FILE, "utf8"),
);
const origin = "https://posthook.dev";
async function networkFetch(url, init) {
  for (let i = 0; i < 5; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      if (i === 4) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}
const response = await networkFetch(
  origin + "/api/upload?filename=expiry-check.log&ttl=15m",
  { method: "POST", body: "expiration boundary smoke test" },
);
assert.equal(response.status, 201);
const share = await response.json();
const now = Math.floor(Date.now() / 1000),
  token = await tokenFor(
    { v: 1, id: share.id, exp: now + 15 },
    secrets.TOKEN_SECRET,
  );
const signed = await signedGet(secrets, "files/" + share.id, now + 5);
assert.equal((await networkFetch(signed)).status, 200);
const index = `expiry/${String((now - 1) * 1000).padStart(13, "0")}/${share.id}`;
await writeFile("/tmp/posthook-empty-index", "expiry", { mode: 0o600 });
execFileSync(
  "cf",
  [
    "r2",
    "objects",
    "put",
    index,
    "--bucket-name",
    "posthook",
    "--file",
    "/tmp/posthook-empty-index",
    "--content-type",
    "application/octet-stream",
    "--content-length",
    "6",
  ],
  { cwd: "/tmp", stdio: ["ignore", "pipe", "pipe"] },
);
console.log(
  "Seeded expired cleanup registration; waiting for boundary and next five-minute cron.",
);
await new Promise((r) => setTimeout(r, 17000));
assert.equal((await networkFetch(signed)).status, 403);
assert.equal(
  (await networkFetch(origin + "/f/" + token, { redirect: "manual" })).status,
  404,
);
assert.equal((await networkFetch(origin + "/api/shares/" + token)).status, 404);
let removed = false;
for (let i = 0; i < 45; i++) {
  const status = (await networkFetch(share.rawUrl, { redirect: "manual" }))
    .status;
  if (status === 404) {
    removed = true;
    break;
  }
  await new Promise((r) => setTimeout(r, 10000));
}
assert.equal(
  removed,
  true,
  "Scheduled cleanup must delete the expired-index file",
);
const objects = JSON.parse(
  execFileSync(
    "cf",
    [
      "r2",
      "objects",
      "list",
      "--bucket-name",
      "posthook",
      "--prefix",
      "expiry/",
      "--per-page",
      "1000",
    ],
    { cwd: "/tmp", encoding: "utf8" },
  ),
);
assert.equal(
  objects.some((x) => x.key === index),
  false,
);
await networkFetch(origin + "/api/shares/" + share.token, {
  method: "DELETE",
  headers: { Authorization: "Bearer " + share.deleteCapability },
});
await mkdir("artifacts", { recursive: true });
await writeFile(
  "artifacts/live-boundaries.json",
  JSON.stringify(
    {
      at: new Date().toISOString(),
      presignedExpired403: true,
      shareExpired404: true,
      cronDeleted: true,
      indexRemoved: true,
    },
    null,
    2,
  ),
);
console.log(
  "PASS production signature expiry, logical expiry, real scheduled deletion and index removal",
);
