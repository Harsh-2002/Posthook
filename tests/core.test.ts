import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boundedBody,
  classify,
  filename,
  disposition,
} from "../worker/files.ts";
import {
  tokenFor,
  verifyToken,
  deletionFor,
  verifyDeletion,
} from "../worker/security.ts";
import { app, cleanup, expiryKey, type Env } from "../worker/index.ts";
const secret = "test-secret-only-not-production-1234567890";
class Store {
  objects = new Map<string, any>();
  failIndex = false;
  failDelete = new Set<string>();
  getCalls = 0;
  async head(key: string) {
    return this.objects.get(key) || null;
  }
  async put(key: string, body: any, options: any = {}) {
    if (key.startsWith("expiry/") && this.failIndex)
      throw Error("index unavailable");
    const o = {
      key,
      size: typeof body === "string" ? body.length : body.byteLength,
      uploaded: new Date(),
      ...options,
    };
    this.objects.set(key, o);
    return o;
  }
  async delete(keys: string | string[]) {
    for (const key of typeof keys === "string" ? [keys] : keys) {
      if (this.failDelete.has(key)) throw Error("delete unavailable");
      this.objects.delete(key);
    }
  }
  async list({ prefix, limit, cursor }: any) {
    const keys = [...this.objects.keys()]
      .sort()
      .filter((x) => x.startsWith(prefix) && (!cursor || x > cursor));
    const objects = keys.slice(0, limit).map((key) => this.objects.get(key));
    return {
      objects,
      truncated: keys.length > limit,
      cursor: objects.at(-1)?.key,
    };
  }
  async get() {
    this.getCalls++;
    throw Error("File byte reads forbidden on normal API");
  }
}
const env = (store = new Store()) =>
  ({
    FILES: store,
    TOKEN_SECRET: secret,
    R2_ACCOUNT_ID: "test-account",
    R2_ACCESS_KEY_ID: "test-id",
    R2_SECRET_ACCESS_KEY: "test-key",
    PUBLIC_ORIGIN: "https://posthook.dev",
  }) as unknown as Env;
function request(bytes: Uint8Array, length?: string) {
  return new Request("https://posthook.dev/api/upload?filename=sample.bin", {
    method: "POST",
    body: bytes as BodyInit,
    headers: length ? { "Content-Length": length } : {},
  });
}
test("strict size enforcement without trusting Content-Length", async () => {
  for (const length of [undefined, "1", "10485760"])
    assert.equal(
      (await boundedBody(request(new Uint8Array(10485760), length))).length,
      10485760,
    );
  for (const length of [undefined, "1", "10485760", "10485761"])
    await assert.rejects(
      boundedBody(request(new Uint8Array(10485761), length)),
      { status: 413 },
    );
  await assert.rejects(boundedBody(request(new Uint8Array())), { status: 400 });
});
test("bounded streaming reader cancels over-limit input", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    pull(c) {
      c.enqueue(new Uint8Array(65536));
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(
    boundedBody(
      new Request("https://example.test", {
        method: "POST",
        body,
        duplex: "half",
      } as any),
    ),
    { status: 413 },
  );
  assert.equal(cancelled, true);
});
test("safe MIME classification, filenames and disposition", () => {
  const text = new TextEncoder().encode("<script>alert(1)</script>");
  for (const name of ["evil.html", "evil.svg", "evil.exe"]) {
    const s = classify(name, text);
    assert.equal(s.inline, false);
    assert.equal(s.contentType, "application/octet-stream");
  }
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const name of ["active.js", "active.bat", "active.ps1"]) {
    const safety = classify(name, png);
    assert.equal(safety.inline, false);
    assert.equal(safety.contentType, "application/octet-stream");
  }
  assert.equal(classify("a.txt", text).previewKind, "text");
  assert.equal(classify("a.ts", text).previewKind, "code");
  assert.equal(
    classify("a.bin", new Uint8Array([0, 1, 255])).previewKind,
    "binary",
  );
  assert.equal(filename('../a\u0000"é.txt'), 'a"é.txt');
  assert.match(disposition('é".txt', false), /^attachment; filename=/);
  assert.doesNotMatch(disposition('é".txt', false), /[\r\n]/);
});
test("authenticated tokens, domain-separated deletion, expiry boundaries", async () => {
  const p = {
    v: 1 as const,
    id: "a".repeat(32),
    exp: Math.floor(Date.now() / 1000) + 60,
  };
  const token = await tokenFor(p, secret);
  assert.deepEqual(await verifyToken(token, secret), p);
  await assert.rejects(verifyToken(token + "x", secret), { status: 404 });
  await assert.rejects(
    verifyToken(
      await tokenFor({ ...p, exp: Math.floor(Date.now() / 1000) }, secret),
      secret,
    ),
    { status: 404 },
  );
  const capability = await deletionFor(token, secret);
  assert.equal(await verifyDeletion(token, capability, secret), true);
  assert.equal(await verifyDeletion(token, token.split(".")[1], secret), false);
});
test("upload registers expiry; metadata excludes private capability; direct redirect never reads bytes", async () => {
  const store = new Store(),
    e = env(store);
  const response = await app.fetch(request(new Uint8Array([42])), e);
  assert.equal(response.status, 201);
  const share = (await response.json()) as any;
  assert.equal(store.objects.size, 2);
  assert.ok(share.deleteCapability);
  const meta = await app.request("/api/shares/" + share.token, {}, e);
  assert.equal(meta.status, 200);
  assert.equal(((await meta.json()) as any).deleteCapability, undefined);
  const raw = await app.request("/f/" + share.token, {}, e);
  assert.equal(raw.status, 302);
  const url = new URL(raw.headers.get("location")!);
  assert.equal(url.hostname, "test-account.r2.cloudflarestorage.com");
  assert.ok(Number(url.searchParams.get("X-Amz-Expires")) <= 3600);
  assert.equal(await raw.text(), "");
  const head = await app.request("/f/" + share.token, { method: "HEAD" }, e);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "1");
  assert.equal(await head.text(), "");
  assert.equal(store.getCalls, 0);
  const unauthorized = await app.request(
    "/api/shares/" + share.token,
    { method: "DELETE" },
    e,
  );
  assert.equal(unauthorized.status, 403);
  const deletion = await app.request(
    "/api/shares/" + share.token,
    {
      method: "DELETE",
      headers: { Authorization: "Bearer " + share.deleteCapability },
    },
    e,
  );
  assert.equal(deletion.status, 204);
  assert.equal((await app.request("/f/" + share.token, {}, e)).status, 404);
  assert.equal(store.objects.size, 0);
});
test("index registration failure rolls back file and never returns success", async () => {
  const store = new Store();
  store.failIndex = true;
  const response = await app.fetch(request(new Uint8Array([1])), env(store));
  assert.equal(response.status, 503);
  assert.equal(store.objects.size, 0);
});
test("cleanup preserves failures, retries idempotently, respects bounded pages and future entries", async () => {
  const store = new Store(),
    now = Date.now();
  for (let i = 0; i < 25; i++) {
    const p = {
      v: 1 as const,
      id: i.toString(16).padStart(32, "0"),
      exp: Math.floor(now / 1000) - 1,
    };
    await store.put("files/" + p.id, "file");
    await store.put(expiryKey(p), "");
  }
  const failed = "files/" + (0).toString(16).padStart(32, "0");
  store.failDelete.add(failed);
  const summary = await cleanup(env(store), now);
  assert.equal(summary.deleted, 19);
  assert.equal(summary.failed, 1);
  assert.ok(store.objects.has(failed));
  store.failDelete.clear();
  await cleanup(env(store), now);
  assert.equal(store.objects.size, 0);
  const p = {
    v: 1 as const,
    id: "f".repeat(32),
    exp: Math.floor(now / 1000) + 60,
  };
  await store.put(expiryKey(p), "");
  await cleanup(env(store), now);
  assert.equal(store.objects.size, 1);
});
test("cleanup recovers when index removal fails after file deletion", async () => {
  const store = new Store(),
    p = { v: 1 as const, id: "a".repeat(32), exp: 1 };
  await store.put("files/" + p.id, "x");
  await store.put(expiryKey(p), "");
  store.failDelete.add(expiryKey(p));
  assert.equal((await cleanup(env(store))).failed, 1);
  assert.equal(store.objects.has("files/" + p.id), false);
  assert.equal(store.objects.has(expiryKey(p)), true);
  store.failDelete.clear();
  await cleanup(env(store));
  assert.equal(store.objects.size, 0);
});
