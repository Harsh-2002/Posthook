#!/usr/bin/env node
import { parseArgs } from "node:util";
import {
  readFile,
  mkdir,
  writeFile,
  rename,
  unlink,
  stat,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join, basename } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
const LIMIT = 10485760;
const help = `Usage: posthook <file> [--ttl 15m|1h|6h|1d|3d|7d] [--json] [--copy] [--preview]
       posthook - --filename output.log [--ttl 1h]
       posthook delete <token-or-link>

Default output: raw URL only. --preview prints the preview URL.
POSTHOOK_ENDPOINT overrides https://posthook.dev for development.
Deletion capabilities are saved locally; POSTHOOK_DELETE_CAPABILITY can supply one explicitly.`;
function run(command, args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(command, args, { stdio: ["pipe", "ignore", "ignore"] });
    p.on("error", reject);
    p.on("close", (code) =>
      code === 0 ? resolve() : reject(Error("command failed")),
    );
    p.stdin.on("error", () => {});
    p.stdin.end(input);
  });
}
async function copy(value) {
  const commands =
    process.platform === "darwin"
      ? [["pbcopy", []]]
      : process.platform === "win32"
        ? [["powershell", ["-NoProfile", "-Command", "$input | Set-Clipboard"]]]
        : [
            ["wl-copy", []],
            ["xclip", ["-selection", "clipboard"]],
            ["xsel", ["--clipboard", "--input"]],
          ];
  for (const [cmd, args] of commands)
    try {
      await run(cmd, args, value);
      return;
    } catch {}
  throw Error(
    "Clipboard unavailable. Install wl-copy or xclip, or copy the printed URL.",
  );
}
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ttl: { type: "string", default: "1h" },
      json: { type: "boolean" },
      copy: { type: "boolean" },
      preview: { type: "boolean" },
      filename: { type: "string" },
      description: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    process.stdout.write(help + "\n");
    return;
  }
  const endpoint = (
    process.env.POSTHOOK_ENDPOINT || "https://posthook.dev"
  ).replace(/\/$/, "");
  const base = new URL(endpoint);
  if (
    !["https:", "http:"].includes(base.protocol) ||
    base.username ||
    base.password
  )
    throw Error("Invalid endpoint.");
  const dir = join(
    process.env.POSTHOOK_CONFIG_HOME || join(homedir(), ".config"),
    "posthook",
    "capabilities",
  );
  const pathFor = (token) =>
    join(dir, createHash("sha256").update(token).digest("hex") + ".json");
  if (positionals[0] === "delete") {
    if (positionals.length !== 2)
      throw Error("Supply a token or share URL to delete.");
    let token = positionals[1];
    if (/^https?:/.test(token)) {
      const url = new URL(token);
      if (!/^\/(s|f)\//.test(url.pathname))
        throw Error("Expected a share URL.");
      token = url.pathname.slice(3);
    }
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))
      throw Error("Invalid share token.");
    let cap = process.env.POSTHOOK_DELETE_CAPABILITY;
    if (!cap)
      try {
        const saved = JSON.parse(await readFile(pathFor(token), "utf8"));
        if (saved.endpoint !== endpoint) throw Error("Endpoint mismatch");
        cap = saved.capability;
      } catch {
        throw Error(
          "No local deletion capability. Set POSTHOOK_DELETE_CAPABILITY to the private value from upload.",
        );
      }
    const response = await fetch(`${endpoint}/api/shares/${token}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${cap}` },
      signal: AbortSignal.timeout(30000),
    });
    if (response.status !== 204)
      throw Error(
        (await response.json()).error?.message ||
          `Delete failed (${response.status})`,
      );
    await unlink(pathFor(token)).catch(() => {});
    process.stdout.write(
      values.json ? JSON.stringify({ deleted: true }) + "\n" : "Deleted\n",
    );
    return;
  }
  if (positionals.length !== 1) throw Error(help);
  if (!["15m", "1h", "6h", "1d", "3d", "7d"].includes(values.ttl))
    throw Error("Choose a supported TTL: 15m, 1h, 6h, 1d, 3d, 7d.");
  const source = positionals[0];
  let bytes;
  if (source === "-") {
    if (!values.filename) throw Error("Piped input requires --filename.");
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > LIMIT) throw Error("File exceeds 10 MiB.");
      chunks.push(chunk);
    }
    bytes = Buffer.concat(chunks);
  } else {
    const info = await stat(source);
    if (!info.isFile()) throw Error("Choose a regular file.");
    if (info.size > LIMIT) throw Error("File exceeds 10 MiB.");
    bytes = await readFile(source);
  }
  if (!bytes.length || bytes.length > LIMIT)
    throw Error("Use a nonempty file up to 10 MiB.");
  const url = new URL("/api/upload", base);
  url.searchParams.set("filename", values.filename || basename(source));
  url.searchParams.set("ttl", values.ttl);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Posthook-Description": encodeURIComponent(values.description || ""),
    },
    body: bytes,
    signal: AbortSignal.timeout(120000),
  });
  const data = await response.json();
  if (response.status !== 201)
    throw Error(data.error?.message || `Upload failed (${response.status})`);
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const target = pathFor(data.token),
      temp = target + "." + randomBytes(6).toString("hex");
    await writeFile(
      temp,
      JSON.stringify({ endpoint, capability: data.deleteCapability }),
      { mode: 0o600, flag: "wx" },
    );
    await rename(temp, target);
  } catch {
    process.stderr.write(
      "Warning: deletion capability could not be saved. Use --json to retain it.\n",
    );
  }
  const output = values.preview ? data.previewUrl : data.rawUrl;
  process.stdout.write(
    values.json ? JSON.stringify(data) + "\n" : output + "\n",
  );
  if (values.copy)
    try {
      await copy(output);
    } catch (e) {
      process.stderr.write(e.message + "\n");
      process.exitCode = 1;
    }
}
main().catch((error) => {
  process.stderr.write(`posthook: ${error.message}\n`);
  process.exitCode = 1;
});
