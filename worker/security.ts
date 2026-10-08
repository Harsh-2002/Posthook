import { ApiError } from "./files.ts";
export interface Payload {
  v: 1;
  id: string;
  exp: number;
}
const encoder = new TextEncoder();
function buffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}
function b64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
function unb64(s: string): Uint8Array {
  if (!/^[\w-]+$/.test(s)) throw Error("encoding");
  return Uint8Array.from(
    atob(
      s.replace(/-/g, "+").replace(/_/g, "/") +
        "=".repeat((4 - (s.length % 4)) % 4),
    ),
    (c) => c.charCodeAt(0),
  );
}
const keys = new Map<string, Promise<CryptoKey>>();
async function key(
  secret: string,
  purpose: "share" | "delete",
): Promise<CryptoKey> {
  if (!secret || secret.length < 32)
    throw new ApiError(
      503,
      "NOT_CONFIGURED",
      "Posthook is not configured. Please try later.",
    );
  const cache = secret + purpose;
  let result = keys.get(cache);
  if (!result) {
    result = (async () => {
      const master = await crypto.subtle.importKey(
        "raw",
        buffer(encoder.encode(secret)),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const derived = await crypto.subtle.sign(
        "HMAC",
        master,
        buffer(encoder.encode(`posthook:${purpose}:v1`)),
      );
      return crypto.subtle.importKey(
        "raw",
        derived,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign", "verify"],
      );
    })();
    keys.set(cache, result);
  }
  return result;
}
export async function tokenFor(
  payload: Payload,
  secret: string,
): Promise<string> {
  const data = b64(encoder.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign(
    "HMAC",
    await key(secret, "share"),
    buffer(encoder.encode(data)),
  );
  return data + "." + b64(new Uint8Array(sig));
}
export async function verifyToken(
  token: string,
  secret: string,
  now = Date.now(),
): Promise<Payload> {
  try {
    if (token.length > 400) throw Error();
    const parts = token.split(".");
    if (parts.length !== 2) throw Error();
    const [data, sig] = parts;
    if (
      !(await crypto.subtle.verify(
        "HMAC",
        await key(secret, "share"),
        buffer(unb64(sig)),
        buffer(encoder.encode(data)),
      ))
    )
      throw Error();
    const p = JSON.parse(new TextDecoder().decode(unb64(data))) as Payload;
    if (
      p.v !== 1 ||
      !/^[a-f0-9]{32}$/.test(p.id) ||
      !Number.isSafeInteger(p.exp) ||
      p.exp * 1000 <= now
    )
      throw Error();
    return p;
  } catch (e) {
    if (e instanceof ApiError && e.status === 503) throw e;
    throw new ApiError(
      404,
      "SHARE_UNAVAILABLE",
      "This share is expired, deleted, or unavailable.",
    );
  }
}
export async function deletionFor(
  token: string,
  secret: string,
): Promise<string> {
  return b64(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        await key(secret, "delete"),
        buffer(encoder.encode(token)),
      ),
    ),
  );
}
export async function verifyDeletion(
  token: string,
  capability: string,
  secret: string,
): Promise<boolean> {
  try {
    return await crypto.subtle.verify(
      "HMAC",
      await key(secret, "delete"),
      buffer(unb64(capability)),
      buffer(encoder.encode(token)),
    );
  } catch {
    return false;
  }
}
