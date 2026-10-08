import { MAX_BYTES, type PreviewKind } from "../shared/contracts.ts";
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function filename(input: string | null): string {
  if (!input)
    throw new ApiError(
      400,
      "FILENAME_REQUIRED",
      "Supply a filename in the filename query parameter.",
    );
  const name = input
    .normalize("NFC")
    .replace(/\\/g, "/")
    .split("/")
    .pop()!
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim()
    .replace(/^\.+/, "");
  if (!name)
    throw new ApiError(
      400,
      "INVALID_FILENAME",
      "Choose a nonempty filename without path or control characters.",
    );
  if (new TextEncoder().encode(name).length > 240)
    throw new ApiError(
      400,
      "FILENAME_TOO_LONG",
      "Use a filename of at most 240 UTF-8 bytes.",
    );
  return name;
}
export async function boundedBody(request: Request): Promise<Uint8Array> {
  const length = request.headers.get("content-length");
  if (length && /^\d+$/.test(length) && Number(length) > MAX_BYTES)
    throw new ApiError(
      413,
      "FILE_TOO_LARGE",
      "The maximum file size is 10 MiB.",
    );
  if (!request.body)
    throw new ApiError(400, "EMPTY_FILE", "Choose a nonempty file.");
  const reader = request.body.getReader();
  const blocks: Uint8Array[] = [];
  let block: Uint8Array | undefined,
    offset = 0,
    total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.length > MAX_BYTES) {
        await reader.cancel();
        throw new ApiError(
          413,
          "FILE_TOO_LARGE",
          "The maximum file size is 10 MiB.",
        );
      }
      total += value.length;
      let i = 0;
      while (i < value.length) {
        if (!block || offset === block.length) {
          block = new Uint8Array(65536);
          blocks.push(block);
          offset = 0;
        }
        const n = Math.min(value.length - i, block.length - offset);
        block.set(value.subarray(i, i + n), offset);
        offset += n;
        i += n;
      }
    }
  } catch (e) {
    try {
      await reader.cancel();
    } catch {}
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      400,
      "UPLOAD_INTERRUPTED",
      "The upload was interrupted. Please try again.",
    );
  } finally {
    reader.releaseLock();
  }
  if (!total) throw new ApiError(400, "EMPTY_FILE", "Choose a nonempty file.");
  const result = new Uint8Array(total);
  let at = 0;
  for (const b of blocks) {
    const n = Math.min(b.length, total - at);
    result.set(b.subarray(0, n), at);
    at += n;
  }
  return result;
}
const code =
  /^(js|jsx|mjs|cjs|ts|tsx|py|go|rs|sh|bash|zsh|c|h|cpp|cs|java|rb|php|sql|css|yaml|yml|toml|ini|conf|dockerfile)$/;
const text = /^(txt|md|markdown|csv|json|jsonl|ndjson|xml|log|rst)$/;
export function classify(
  name: string,
  bytes: Uint8Array,
): { contentType: string; previewKind: PreviewKind; inline: boolean } {
  const ext = name.split(".").pop()!.toLowerCase(),
    head = bytes.subarray(0, 4096);
  const match = (seq: number[], at = 0) =>
    seq.every((x, i) => head[at + i] === x);
  const ascii = (at: number, n: number) =>
    String.fromCharCode(...head.subarray(at, at + n));
  const active =
    /^(html?|svg|svgz|xhtml|exe|dll|com|msi|wasm|swf|jar|app|bat|cmd|ps1|psm1|vbs|vbe|scr|hta|lnk)$/.test(
      ext,
    );
  if (active)
    return {
      contentType: "application/octet-stream",
      previewKind: "binary",
      inline: false,
    };
  // Source extensions stay attachments even if bytes resemble a media signature.
  if (code.test(ext) || name.toLowerCase() === "dockerfile") {
    let previewKind: PreviewKind = "binary";
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
      if (!head.includes(0)) previewKind = "code";
    } catch {}
    return {
      contentType: "application/octet-stream",
      previewKind,
      inline: false,
    };
  }
  let type = "",
    kind: PreviewKind = "binary";
  if (match([137, 80, 78, 71, 13, 10, 26, 10])) {
    type = "image/png";
    kind = "image";
  } else if (match([255, 216, 255])) {
    type = "image/jpeg";
    kind = "image";
  } else if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) {
    type = "image/gif";
    kind = "image";
  } else if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    type = "image/webp";
    kind = "image";
  } else if (ascii(4, 4) === "ftyp" && /avif|avis/.test(ascii(8, 24))) {
    type = "image/avif";
    kind = "image";
  } else if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE") {
    type = "audio/wav";
    kind = "audio";
  } else if (ascii(0, 4) === "OggS") {
    type = ext === "ogv" ? "video/ogg" : "audio/ogg";
    kind = ext === "ogv" ? "video" : "audio";
  } else if (
    ascii(0, 3) === "ID3" ||
    (head[0] === 255 && (head[1] & 0xe0) === 0xe0)
  ) {
    type = "audio/mpeg";
    kind = "audio";
  } else if (ascii(4, 4) === "ftyp") {
    type = ext === "m4a" ? "audio/mp4" : "video/mp4";
    kind = ext === "m4a" ? "audio" : "video";
  } else if (match([26, 69, 223, 163])) {
    type = "video/webm";
    kind = "video";
  } else if (ascii(0, 5) === "%PDF-") {
    type = "application/pdf";
    kind = "document";
  } else if (match([80, 75, 3, 4]) || match([80, 75, 5, 6])) {
    const office: Record<string, string> = {
      docx: "wordprocessingml.document",
      xlsx: "spreadsheetml.sheet",
      pptx: "presentationml.presentation",
    };
    type = office[ext]
      ? `application/vnd.openxmlformats-officedocument.${office[ext]}`
      : "application/zip";
    kind = office[ext] ? "document" : "archive";
  } else if (match([31, 139])) {
    type = "application/gzip";
    kind = "archive";
  } else if (ascii(257, 5) === "ustar") {
    type = "application/x-tar";
    kind = "archive";
  } else if (
    text.test(ext) ||
    code.test(ext) ||
    name.toLowerCase() === "dockerfile"
  ) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
      if (!head.includes(0)) {
        kind =
          code.test(ext) || name.toLowerCase() === "dockerfile"
            ? "code"
            : "text";
        type =
          kind === "code"
            ? "application/octet-stream"
            : "text/plain; charset=utf-8";
      }
    } catch {}
  }
  if (!type) type = "application/octet-stream";
  return {
    contentType: type,
    previewKind: kind,
    inline: kind === "image" || kind === "audio" || kind === "video",
  };
}
export function disposition(name: string, inline: boolean): string {
  const fallback = name.replace(/[^\x20-\x7e]|["\\;]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`;
}
