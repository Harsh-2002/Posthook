import { Hono } from "hono";
import { AwsClient } from "aws4fetch";
import {
  TTL_OPTIONS,
  shareText,
  type Share,
  type UploadResult,
  type PreviewKind,
} from "../shared/contracts.ts";
import {
  ApiError,
  boundedBody,
  classify,
  disposition,
  filename,
} from "./files.ts";
import {
  deletionFor,
  tokenFor,
  verifyDeletion,
  verifyToken,
  type Payload,
} from "./security.ts";
import { openapi } from "./openapi.ts";
export interface Env {
  FILES: R2Bucket;
  ASSETS: Fetcher;
  TOKEN_SECRET: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  R2_ACCOUNT_ID: string;
  PUBLIC_ORIGIN: string;
  ALLOW_TEST_TTL?: string;
}
export const expiryKey = (p: Payload) =>
  `expiry/${String(p.exp * 1000).padStart(13, "0")}/${p.id}`;
export const app = new Hono<{ Bindings: Env }>();
app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "private, no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Robots-Tag", "noindex, nofollow");
  c.header("Access-Control-Allow-Origin", "*");
  c.header(
    "Access-Control-Expose-Headers",
    "Content-Length, Content-Type, X-Posthook-Expires-At",
  );
});
app.options("*", (c) => {
  c.header("Access-Control-Allow-Methods", "GET, HEAD, POST, DELETE, OPTIONS");
  c.header(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Posthook-Description, Authorization, Range",
  );
  return c.body(null, 204);
});
app.onError((error, c) => {
  const e =
    error instanceof ApiError
      ? error
      : new ApiError(
          503,
          "SERVICE_UNAVAILABLE",
          "Posthook is temporarily unavailable. Please try again.",
        );
  if (e.status === 503)
    console.error(JSON.stringify({ event: "request_failure", code: e.code }));
  return c.json(
    { error: { code: e.code, message: e.message } },
    e.status as 400,
  );
});
app.notFound((c) =>
  c.json(
    { error: { code: "NOT_FOUND", message: "This endpoint does not exist." } },
    404,
  ),
);
function configured(env: Env) {
  if (
    !env.TOKEN_SECRET ||
    !env.R2_ACCOUNT_ID ||
    !env.R2_ACCESS_KEY_ID ||
    !env.R2_SECRET_ACCESS_KEY
  )
    throw new ApiError(
      503,
      "NOT_CONFIGURED",
      "Posthook is not configured. Please try later.",
    );
}
function result(token: string, p: Payload, obj: R2Object, env: Env): Share {
  const m = obj.customMetadata || {};
  const rawUrl = `${env.PUBLIC_ORIGIN}/f/${token}`;
  const previewKind = (m.previewKind || "binary") as PreviewKind;
  const file = {
    id: p.id,
    token,
    filename: m.filename || "file",
    contentType: obj.httpMetadata?.contentType || "application/octet-stream",
    size: obj.size,
    createdAt: m.createdAt || obj.uploaded.toISOString(),
    expiresAt: new Date(p.exp * 1000).toISOString(),
    description: m.description || "",
    previewKind,
    previewUrl: `${env.PUBLIC_ORIGIN}/s/${token}`,
    rawUrl,
  };
  return { ...file, ...shareText(file) };
}
async function object(env: Env, p: Payload): Promise<R2Object> {
  const obj = await env.FILES.head(`files/${p.id}`);
  if (!obj)
    throw new ApiError(
      404,
      "SHARE_UNAVAILABLE",
      "This share is expired, deleted, or unavailable.",
    );
  if (p.exp * 1000 <= Date.now())
    throw new ApiError(404, "SHARE_UNAVAILABLE", "This share has expired.");
  return obj;
}
app.post("/api/upload", async (c) => {
  configured(c.env);
  const name = filename(c.req.query("filename") || null),
    ttl = c.req.query("ttl") || "1h";
  const choice = TTL_OPTIONS.find((x) => x.value === ttl);
  const seconds =
    choice?.seconds ||
    (c.env.ALLOW_TEST_TTL === "local-only" && /^\d+s$/.test(ttl)
      ? Number(ttl.slice(0, -1))
      : 0);
  if (!seconds || seconds > 604800)
    throw new ApiError(
      400,
      "INVALID_TTL",
      "Choose 15m, 1h, 6h, 1d, 3d, or 7d.",
    );
  let description = "";
  try {
    description = decodeURIComponent(
      c.req.header("X-Posthook-Description") || "",
    )
      .normalize("NFC")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .trim();
  } catch {
    throw new ApiError(
      400,
      "INVALID_DESCRIPTION",
      "Percent-encode the description header.",
    );
  }
  if (new TextEncoder().encode(description).length > 512)
    throw new ApiError(
      400,
      "DESCRIPTION_TOO_LONG",
      "Use a description of at most 512 UTF-8 bytes.",
    );
  const bytes = await boundedBody(c.req.raw);
  const safety = classify(name, bytes);
  const createdAt = new Date().toISOString(),
    p: Payload = {
      v: 1,
      id: [...crypto.getRandomValues(new Uint8Array(16))]
        .map((x) => x.toString(16).padStart(2, "0"))
        .join(""),
      exp: Math.floor(Date.now() / 1000) + seconds,
    };
  const token = await tokenFor(p, c.env.TOKEN_SECRET),
    deleteCapability = await deletionFor(token, c.env.TOKEN_SECRET),
    key = `files/${p.id}`;
  const file = await c.env.FILES.put(key, bytes, {
    httpMetadata: {
      contentType: safety.contentType,
      contentDisposition: disposition(name, safety.inline),
      cacheControl: "private, no-store",
    },
    customMetadata: {
      filename: name,
      size: String(bytes.length),
      createdAt,
      expiresAt: new Date(p.exp * 1000).toISOString(),
      description,
      previewKind: safety.previewKind,
    },
    storageClass: "Standard",
  });
  if (!file)
    throw new ApiError(
      503,
      "UPLOAD_FAILED",
      "The file could not be stored. Try again.",
    );
  try {
    const entry = await c.env.FILES.put(expiryKey(p), "", {
      httpMetadata: {
        contentType: "application/octet-stream",
        cacheControl: "private, no-store",
      },
    });
    if (!entry) throw Error("index");
  } catch {
    try {
      await c.env.FILES.delete(key);
    } catch {
      console.error(JSON.stringify({ event: "upload_rollback_failed" }));
    }
    throw new ApiError(
      503,
      "CLEANUP_REGISTRATION_FAILED",
      "The share could not be registered. Please upload again.",
    );
  }
  return c.json(
    {
      ...result(token, p, file, c.env),
      deleteCapability,
    } satisfies UploadResult,
    201,
  );
});
app.get("/api/shares/:token", async (c) => {
  const token = c.req.param("token"),
    p = await verifyToken(token, c.env.TOKEN_SECRET);
  return c.json(result(token, p, await object(c.env, p), c.env));
});
export async function signedGet(
  env: Env,
  key: string,
  expires: number,
  downloadDisposition?: string,
): Promise<string> {
  configured(env);
  const now = Math.floor(Date.now() / 1000),
    duration = Math.min(604800, expires - now);
  if (duration < 1)
    throw new ApiError(404, "SHARE_UNAVAILABLE", "This share has expired.");
  const url = new URL(
    `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/posthook/${key}`,
  );
  url.searchParams.set("X-Amz-Expires", String(duration));
  if (downloadDisposition)
    url.searchParams.set("response-content-disposition", downloadDisposition);
  const aws = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    service: "s3",
    region: "auto",
  });
  const signed = await aws.sign(url, {
    method: "GET",
    aws: {
      signQuery: true,
      datetime: new Date(now * 1000).toISOString().replace(/[:-]|\.\d{3}/g, ""),
    },
  });
  return signed.url;
}
app.get("/f/:token", async (c) => {
  const p = await verifyToken(c.req.param("token"), c.env.TOKEN_SECRET),
    obj = await object(c.env, p);
  // Hono dispatches HEAD through GET; handle it before generating a signed URL.
  if (c.req.raw.method === "HEAD") {
    c.header("Content-Length", String(obj.size));
    c.header(
      "Content-Type",
      obj.httpMetadata?.contentType || "application/octet-stream",
    );
    c.header("X-Posthook-Expires-At", new Date(p.exp * 1000).toISOString());
    return c.body(null, 200);
  }
  const url = await signedGet(
    c.env,
    `files/${p.id}`,
    p.exp,
    c.req.query("download") === "1"
      ? disposition(obj.customMetadata?.filename || "file", false)
      : undefined,
  );
  return c.redirect(url, 302);
});
app.delete("/api/shares/:token", async (c) => {
  const token = c.req.param("token"),
    p = await verifyToken(token, c.env.TOKEN_SECRET),
    cap = c.req.header("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!cap || !(await verifyDeletion(token, cap, c.env.TOKEN_SECRET)))
    throw new ApiError(
      403,
      "DELETE_UNAUTHORIZED",
      "Supply the private deletion capability returned at upload.",
    );
  await c.env.FILES.delete(`files/${p.id}`);
  try {
    await c.env.FILES.delete(expiryKey(p));
  } catch {
    console.error(JSON.stringify({ event: "delete_index_retry" }));
  }
  return c.body(null, 204);
});
app.get("/api/health", (c) => {
  configured(c.env);
  return c.json({ status: "ok", version: "1.0.0" });
});
app.get("/api/openapi.json", (c) => c.json(openapi));
export async function cleanup(
  env: Pick<Env, "FILES">,
  now = Date.now(),
): Promise<{ deleted: number; failed: number }> {
  let cursor: string | undefined,
    deleted = 0,
    failed = 0;
  for (let page = 0; page < 2; page++) {
    const list = await env.FILES.list({ prefix: "expiry/", limit: 10, cursor });
    const due = list.objects.filter(
      (o) =>
        /^expiry\/\d{13}\/[a-f0-9]{32}$/.test(o.key) &&
        Number(o.key.split("/")[1]) <= now,
    );
    const successful: string[] = [];
    for (let i = 0; i < due.length; i += 4) {
      const batch = due.slice(i, i + 4);
      const results = await Promise.allSettled(
        batch.map((o) => env.FILES.delete(`files/${o.key.split("/")[2]}`)),
      );
      results.forEach((r, j) => {
        if (r.status === "fulfilled") {
          successful.push(batch[j].key);
          deleted++;
        } else failed++;
      });
    }
    if (successful.length)
      try {
        await env.FILES.delete(successful);
      } catch {
        failed += successful.length;
      }
    if (
      !list.truncated ||
      list.objects.some((o) => Number(o.key.split("/")[1]) > now)
    )
      break;
    cursor = list.cursor;
  }
  return { deleted, failed };
}
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const path = new URL(request.url).pathname;
    return path.startsWith("/api/") || path.startsWith("/f/")
      ? app.fetch(request, env, ctx)
      : env.ASSETS.fetch(request);
  },
  async scheduled(
    _event: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ) {
    const summary = await cleanup(env);
    console.log(JSON.stringify({ event: "cleanup", ...summary }));
  },
};
