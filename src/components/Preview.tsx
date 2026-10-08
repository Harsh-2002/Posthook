import { useEffect, useState } from "react";
import {
  File,
  FileCode2,
  FileText,
  FileArchive,
  Image,
  Music2,
  Film,
  Download,
  Loader2,
} from "lucide-react";
import { TEXT_PREVIEW_BYTES, type PreviewKind } from "../../shared/contracts";
export function FileIcon({
  kind,
  size = 24,
}: {
  kind: PreviewKind;
  size?: number;
}) {
  const Icon = {
    image: Image,
    audio: Music2,
    video: Film,
    text: FileText,
    code: FileCode2,
    document: FileText,
    archive: FileArchive,
    binary: File,
  }[kind];
  return <Icon size={size} strokeWidth={1.6} />;
}
export function localKind(file: File): PreviewKind {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (/^(svg|svgz|html?|xhtml|exe|dll|wasm)$/.test(ext)) return "binary";
  if (
    file.type === "image/svg+xml" ||
    file.type === "text/html" ||
    file.type === "application/xhtml+xml"
  )
    return "binary";
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("video/")) return "video";
  if (/^(txt|md|csv|json|xml|log)$/.test(ext)) return "text";
  if (/^(js|ts|tsx|jsx|py|go|rs|sh|css|yaml|yml|toml)$/.test(ext))
    return "code";
  if (/^(zip|tar|gz|7z|rar)$/.test(ext)) return "archive";
  if (/^(pdf|docx|xlsx|pptx)$/.test(ext)) return "document";
  return "binary";
}
export default function Preview({
  kind,
  url,
  name,
  localFile,
  size,
}: {
  kind: PreviewKind;
  url?: string;
  name: string;
  localFile?: File;
  size: number;
}) {
  const [text, setText] = useState<string | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    setText(null);
    setError("");
    if (kind !== "text" && kind !== "code") return;
    const controller = new AbortController();
    let ignore = false;
    async function load() {
      try {
        let bytes: Uint8Array;
        if (localFile) {
          bytes = new Uint8Array(
            await localFile.slice(0, TEXT_PREVIEW_BYTES).arrayBuffer(),
          );
        } else {
          const response = await fetch(url!, {
            headers: { Range: `bytes=0-${TEXT_PREVIEW_BYTES - 1}` },
            signal: controller.signal,
            cache: "no-store",
            referrerPolicy: "no-referrer",
          });
          if (!response.ok || !response.body)
            throw Error(
              "The text could not be loaded. The share may have expired.",
            );
          const reader = response.body.getReader(),
            parts: Uint8Array[] = [];
          let total = 0;
          try {
            while (total < TEXT_PREVIEW_BYTES) {
              const r = await reader.read();
              if (r.done) break;
              const piece = r.value.subarray(0, TEXT_PREVIEW_BYTES - total);
              parts.push(piece);
              total += piece.length;
            }
          } finally {
            await reader.cancel();
          }
          bytes = new Uint8Array(total);
          let at = 0;
          for (const p of parts) {
            bytes.set(p, at);
            at += p.length;
          }
        }
        if (!ignore) setText(new TextDecoder().decode(bytes, { stream: true }));
      } catch (e) {
        if (!ignore && !controller.signal.aborted)
          setError((e as Error).message);
      }
    }
    load();
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [url, localFile, kind]);
  if (error)
    return (
      <div className="preview-fallback">
        <FileIcon kind={kind} size={40} />
        <p>{error}</p>
      </div>
    );
  if (kind === "image")
    return (
      <div className="image-preview">
        <img
          src={url}
          alt={name}
          onError={() =>
            setError(
              "This browser cannot preview this image. Download the original to open it.",
            )
          }
          referrerPolicy="no-referrer"
        />
      </div>
    );
  if (kind === "audio")
    return (
      <div className="audio-preview">
        <div className="audio-art">
          <Music2 size={48} strokeWidth={1} />
        </div>
        <audio
          controls
          preload="metadata"
          src={url}
          onError={() =>
            setError(
              "This audio format is not playable in this browser. Download the file to listen.",
            )
          }
          aria-label={name}
        />
      </div>
    );
  if (kind === "video")
    return (
      <div className="video-preview">
        <video
          controls
          playsInline
          preload="metadata"
          src={url}
          onError={() =>
            setError(
              "This video format is not playable in this browser. Download the file to watch.",
            )
          }
          aria-label={name}
        />
      </div>
    );
  if (kind === "text" || kind === "code")
    return (
      <div className="text-preview">
        {text === null ? (
          <div className="loading">
            <Loader2 className="spin" size={20} />
            Loading preview…
          </div>
        ) : (
          <pre tabIndex={0}>{text}</pre>
        )}
        {size > TEXT_PREVIEW_BYTES && (
          <div className="truncation">
            Showing the first 64 KiB. Download for the complete file.
          </div>
        )}
      </div>
    );
  return (
    <div className="preview-fallback">
      <FileIcon kind={kind} size={48} />
      <p>
        {kind === "document"
          ? "Ready to read."
          : kind === "archive"
            ? "Everything, neatly packed."
            : "Ready for the next step."}
      </p>
      <span>This format is available as a download.</span>
      <Download size={16} />
    </div>
  );
}
