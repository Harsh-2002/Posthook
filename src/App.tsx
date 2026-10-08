import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Upload,
  ClipboardPaste,
  Copy,
  Check,
  Clock3,
  ShieldCheck,
  Terminal,
  Download,
  Trash2,
  Plus,
  Pencil,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { Button } from "./components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./components/ui/select";
import Preview, { FileIcon, localKind } from "./components/Preview";
import {
  MAX_BYTES,
  TTL_OPTIONS,
  formatBytes,
  remaining,
  type Share,
  type UploadResult,
} from "../shared/contracts";
const AnnotationEditor = lazy(() => import("./components/AnnotationEditor"));
function timestamp(s: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(s));
}
function useSystemTheme() {
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle("dark", query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
}
function CopyButton({
  value,
  label,
  compact = false,
}: {
  value: string;
  label: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [value],
  );
  useEffect(() => {
    setCopied(false);
    setError("");
  }, [value]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setError("");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Copy unavailable. Select the link and copy it manually.");
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size={compact ? "icon" : "default"}
        aria-label={copied ? "Copied" : label}
        title={label}
        onClick={copy}
      >
        {copied ? <Check size={16} /> : <Copy size={16} />}{" "}
        {!compact && (copied ? "Copied" : label)}
      </Button>
      <span className="sr-only" role="status">
        {copied ? "Copied to clipboard" : error}
      </span>
    </>
  );
}
function Links({ share }: { share: Share }) {
  return (
    <div className="single-share-link">
      <div className="link-field">
        <label className="sr-only" htmlFor="share-url">
          Share link
        </label>
        <div>
          <input
            id="share-url"
            readOnly
            value={share.previewUrl}
            onFocus={(e) => e.target.select()}
          />
          <CopyButton value={share.previewUrl} label="Copy link" />
        </div>
      </div>
      <div className="link-options">
        <a href={share.previewUrl} target="_blank" rel="noreferrer">
          Open preview <ArrowUpRight size={13} />
        </a>
        <details className="agent-copy">
          <summary>Copy for AI</summary>
          <div>
            <CopyButton
              label="Inspect / Explain"
              value={share.aiPrompts.inspect}
            />
            <CopyButton
              label="Debug / Implement"
              value={share.aiPrompts.debug}
            />
            <CopyButton
              label="Summarize / Review"
              value={share.aiPrompts.review}
            />
            <CopyButton label="Copy Markdown" value={share.markdown} />
          </div>
        </details>
      </div>
    </div>
  );
}
function FileMeta({ share, now }: { share: Share; now: number }) {
  return (
    <div className="file-meta">
      <span>
        <Clock3 size={14} />
        {remaining(share.expiresAt, now)}
      </span>
      <span title={share.createdAt}>Uploaded {timestamp(share.createdAt)}</span>
      <span title={share.expiresAt}>Expires {timestamp(share.expiresAt)}</span>
    </div>
  );
}
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
function Unavailable() {
  return (
    <div className="unavailable">
      <div className="unavailable-icon">
        <Clock3 size={34} />
      </div>
      <h1>This link has run its course.</h1>
      <p>
        The share has expired, been deleted, or the link is invalid. Ask the
        sender for a fresh link.
      </p>
      <Button asChild>
        <a href="/">
          Create a new share
          <ArrowRight size={16} />
        </a>
      </Button>
    </div>
  );
}
function SharePage({ token }: { token: string }) {
  const [share, setShare] = useState<Share | null>(null),
    [state, setState] = useState<"loading" | "ready" | "unavailable" | "error">(
      "loading",
    );
  const now = useNow();
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/shares/${encodeURIComponent(token)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) {
          setState(r.status === 404 ? "unavailable" : "error");
          return;
        }
        setShare(await r.json());
        setState("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("error");
      });
    return () => controller.abort();
  }, [token]);
  if (state === "unavailable" || (share && Date.parse(share.expiresAt) <= now))
    return <Unavailable />;
  if (state === "loading")
    return (
      <div className="loading page-loading">
        <Loader2 className="spin" />
        Opening your share…
      </div>
    );
  if (state === "error")
    return (
      <div className="unavailable">
        <AlertCircle size={32} />
        <h1>We couldn’t open this share.</h1>
        <p>Posthook is temporarily unavailable. Please try again.</p>
        <Button onClick={() => location.reload()}>Try again</Button>
      </div>
    );
  return (
    share && (
      <main className="share-page">
        <div className="share-page-heading">
          <div className="file-title">
            <div className="file-icon">
              <FileIcon kind={share.previewKind} />
            </div>
            <div>
              <h1>{share.filename}</h1>
              <p>
                {formatBytes(share.size)} <span>·</span>{" "}
                {share.contentType.split(";")[0]}
              </p>
            </div>
          </div>
          <Button asChild>
            <a href={`${share.rawUrl}?download=1`}>
              <Download size={16} />
              Download
            </a>
          </Button>
        </div>
        <FileMeta share={share} now={now} />
        {share.description && (
          <p className="description">{share.description}</p>
        )}
        <div className="share-page-preview">
          <Preview
            kind={share.previewKind}
            url={share.rawUrl}
            name={share.filename}
            size={share.size}
          />
        </div>
        <Links share={share} />
        <div className="share-page-bottom">
          <ShieldCheck size={16} />
          <p>A temporary handoff. No account required.</p>
          <a href="/">
            Create a new share
            <ArrowUpRight size={15} />
          </a>
        </div>
      </main>
    )
  );
}
function UploadPage() {
  const [file, setFile] = useState<File | null>(null),
    [ttl, setTtl] = useState("1h"),
    [result, setResult] = useState<UploadResult | null>(null),
    [shares, setShares] = useState<UploadResult[]>([]),
    [progress, setProgress] = useState(0),
    [status, setStatus] = useState<
      "idle" | "uploading" | "processing" | "done"
    >("idle"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [dragging, setDragging] = useState(false),
    [annotating, setAnnotating] = useState(false),
    [deleting, setDeleting] = useState(false),
    [queued, setQueued] = useState(0),
    [url, setUrl] = useState<string>();
  const input = useRef<HTMLInputElement>(null),
    xhr = useRef<XMLHttpRequest | null>(null),
    queue = useRef<File[]>([]),
    deletionPending = useRef(false);
  const now = useNow(),
    busy = status === "uploading" || status === "processing";
  const kind = result?.previewKind ?? (file ? localKind(file) : "binary");
  const expired = !!result && Date.parse(result.expiresAt) <= now;
  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  useEffect(
    () => () => {
      xhr.current?.abort();
    },
    [],
  );
  function selectFile(next: File | null) {
    setResult(null);
    setFile(next);
    setStatus("idle");
    setProgress(0);
    setError("");
    setNotice("");
    setAnnotating(false);
  }
  function choose(files: File[]) {
    if (deletionPending.current) return;
    const valid = files.filter((f) => f.size > 0 && f.size <= MAX_BYTES);
    const rejected = files.length - valid.length;
    if (!valid.length) {
      setError("Choose a nonempty file up to 10 MiB.");
      return;
    }
    if (xhr.current) {
      queue.current.push(...valid);
      setQueued(queue.current.length);
      setNotice(
        `${valid.length === 1 ? "File" : "Files"} queued. Your upload will finish first.`,
      );
    } else {
      selectFile(valid[0]);
      queue.current.push(...valid.slice(1));
      setQueued(queue.current.length);
    }
    if (rejected)
      setError(
        `${rejected} file${rejected > 1 ? "s were" : " was"} skipped. Each file must be nonempty and at most 10 MiB.`,
      );
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (e.target instanceof Element && e.target.closest('[role="dialog"]'))
        return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) {
        e.preventDefault();
        choose(files);
      }
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);
  async function paste() {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type)
          files.push(
            new File(
              [await item.getType(type)],
              `clipboard-${Date.now()}-${files.length}.${type.split("/")[1].replace("jpeg", "jpg")}`,
              { type },
            ),
          );
      }
      if (!files.length) throw Error();
      choose(files);
    } catch {
      setError("Paste a copied image with Ctrl/⌘ + V, or choose a file.");
    }
  }
  function next() {
    selectFile(queue.current.shift() ?? null);
    setQueued(queue.current.length);
  }
  function upload() {
    if (!file || xhr.current) return;
    setError("");
    setNotice("");
    setStatus("uploading");
    setProgress(0);
    const request = new XMLHttpRequest();
    xhr.current = request;
    request.open(
      "POST",
      `/api/upload?filename=${encodeURIComponent(file.name)}&ttl=${ttl}`,
    );
    request.setRequestHeader(
      "Content-Type",
      file.type || "application/octet-stream",
    );
    request.timeout = 120000;
    request.upload.onprogress = (e) => {
      if (e.lengthComputable)
        setProgress(Math.round((e.loaded / e.total) * 100));
    };
    request.upload.onload = () => setStatus("processing");
    request.onload = () => {
      xhr.current = null;
      try {
        const body: UploadResult & { error?: { message?: string } } =
          JSON.parse(request.responseText);
        if (request.status !== 201)
          throw Error(body.error?.message || "Upload failed. Try again.");
        setShares((old) => [body, ...old]);
        setResult(body);
        setFile(null);
        setStatus("done");
        setProgress(100);
      } catch (e) {
        setError((e as Error).message);
        setStatus("idle");
      }
    };
    const fail = (message: string) => {
      xhr.current = null;
      setError(message);
      setStatus("idle");
    };
    request.onerror = () =>
      fail("Upload failed. Check your connection and try again.");
    request.ontimeout = () => fail("Upload timed out. Try again.");
    request.send(file);
  }
  async function remove() {
    if (!result || deleting) return;
    const target = result;
    deletionPending.current = true;
    setDeleting(true);
    setError("");
    try {
      const response = await fetch(`/api/shares/${target.token}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${target.deleteCapability}` },
      });
      if (response.status !== 204)
        throw Error("Could not delete the share. Try again.");
      setShares((old) => old.filter((s) => s.id !== target.id));
      setResult((current) => (current?.id === target.id ? null : current));
      setNotice("Share deleted.");
      setStatus("idle");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      deletionPending.current = false;
      setDeleting(false);
    }
  }
  const name = result?.filename ?? file?.name;
  return (
    <main className="studio-main">
      <section
        className={`share-studio ${result ? "is-shared" : ""} ${dragging ? "dragging" : ""}`}
        aria-labelledby="upload-heading"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node))
            setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          choose(Array.from(e.dataTransfer.files));
        }}
      >
        <div className="studio-heading">
          <h1 id="upload-heading">Share a file</h1>
          {(file || result) && (
            <div className="studio-pickers">
              <Button
                variant="ghost"
                disabled={deleting}
                onClick={paste}
                aria-label="Paste a file"
              >
                <ClipboardPaste size={16} />
                Paste
              </Button>
              <Button variant="outline" onClick={() => input.current?.click()}>
                <Plus size={16} />
                Choose file
              </Button>
            </div>
          )}
        </div>
        <input
          ref={input}
          type="file"
          multiple
          className="sr-only"
          aria-label="Choose a file to share"
          onChange={(e) => {
            if (e.target.files?.length) choose(Array.from(e.target.files));
            e.target.value = "";
          }}
        />
        {shares.length > 0 && (shares.length > 1 || file || !result) && (
          <div className="session-bar">
            <Select
              value={result?.id ?? "draft"}
              disabled={busy || deleting}
              onValueChange={(id) => {
                if (id === "draft") {
                  next();
                  return;
                }
                const share = shares.find((s) => s.id === id);
                if (share) {
                  if (file) {
                    queue.current.unshift(file);
                    setQueued(queue.current.length);
                  }
                  setFile(null);
                  setResult(share);
                  setStatus("done");
                  setError("");
                  setNotice("");
                }
              }}
            >
              <SelectTrigger
                aria-label="Shares this session"
                className="session-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">
                  {file ? file.name : "New file"}
                </SelectItem>
                {shares.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.filename}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span>
              {shares.length} share{shares.length > 1 ? "s" : ""} this session
            </span>
          </div>
        )}
        <div className={`studio-stage ${name ? "has-content" : ""}`}>
          {expired ? (
            <div className="studio-empty">
              <Clock3 size={28} />
              <h2>This share has expired.</h2>
              <Button variant="outline" onClick={next}>
                Share another file
              </Button>
            </div>
          ) : name ? (
            <>
              <Preview
                key={result?.id ?? url}
                kind={kind}
                url={result?.rawUrl ?? url}
                localFile={file ?? undefined}
                name={name}
                size={result?.size ?? file!.size}
              />
              {file && kind === "image" && (
                <Button
                  className="edit-image-action"
                  disabled={busy}
                  onClick={() => setAnnotating(true)}
                >
                  <Pencil size={16} />
                  Edit image
                </Button>
              )}
              {file && (
                <Button
                  className="clear-file"
                  variant="outline"
                  size="icon"
                  disabled={busy}
                  aria-label="Remove selected file"
                  onClick={next}
                >
                  <X size={16} />
                </Button>
              )}
            </>
          ) : (
            <div className="studio-empty dropzone">
              <button
                type="button"
                className="dropzone-target"
                aria-label="Click to choose a file"
                onClick={() => input.current?.click()}
              />
              <Upload size={28} strokeWidth={1.5} />
              <h2>Drop your file here</h2>
              <p>Click to upload or paste from your clipboard.</p>
              <div className="picker-actions">
                <Button onClick={() => input.current?.click()}>
                  <Plus size={16} />
                  Choose file
                </Button>
                <Button variant="outline" onClick={paste}>
                  <ClipboardPaste size={16} />
                  Paste
                </Button>
              </div>
              <span className="paste-hint">
                or press <kbd>⌘ / Ctrl</kbd> + <kbd>V</kbd>
              </span>
            </div>
          )}
        </div>
        {name && (
          <div className="studio-file-line selected-file">
            <FileIcon kind={kind} size={16} />
            <strong title={name}>{name}</strong>
            <span>{formatBytes(result?.size ?? file!.size)}</span>
          </div>
        )}
        {result ? (
          <div className="studio-shared">
            {!expired && (
              <>
                <Links share={result} />
                <div className="studio-share-actions">
                  <span title={timestamp(result.expiresAt)}>
                    Expires {timestamp(result.expiresAt)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Delete share"
                    title="Delete share"
                    disabled={deleting}
                    onClick={remove}
                  >
                    {deleting ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <Trash2 size={16} />
                    )}
                  </Button>
                  <Button variant="outline" disabled={deleting} onClick={next}>
                    <Plus size={16} />
                    {queued ? "Next file" : "New file"}
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="studio-compose">
            <Select value={ttl} onValueChange={setTtl} disabled={busy}>
              <SelectTrigger className="ttl-select" aria-label="Expire after">
                <Clock3 size={15} />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TTL_OPTIONS.map((t) => (
                  <SelectItem value={t.value} key={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              className="studio-submit"
              disabled={!file || busy}
              onClick={upload}
            >
              {busy ? (
                <Loader2 className="spin" size={16} />
              ) : (
                <ArrowUpRight size={16} />
              )}
              {status === "processing"
                ? "Finishing…"
                : busy
                  ? `Uploading ${progress}%`
                  : "Share file"}
            </Button>
          </div>
        )}
        {busy && (
          <progress
            className="studio-progress"
            aria-label="Upload progress"
            value={progress}
            max={100}
          />
        )}
        {error && (
          <p className="studio-message error" role="alert">
            <AlertCircle size={16} />
            {error}
          </p>
        )}
        {notice && (
          <p className="studio-message" role="status">
            {notice}
          </p>
        )}
        <div className="studio-footnote">
          <span>
            {queued
              ? `${queued} file${queued > 1 ? "s" : ""} queued`
              : "Anyone with the link can preview and download."}
          </span>
        </div>
      </section>
      {annotating && file && (
        <Suspense fallback={<div className="loading">Loading editor…</div>}>
          <AnnotationEditor
            file={file}
            onClose={() => setAnnotating(false)}
            onApply={(edited) => {
              setFile(edited);
              setAnnotating(false);
            }}
          />
        </Suspense>
      )}
    </main>
  );
}
function Guide() {
  const origin = location.origin;
  return (
    <main className="guide">
      <a href="/" className="back-link">
        ← Back to Posthook
      </a>
      <h1>A tiny API. A useful handoff.</h1>
      <p>
        Upload bytes, get a link, pass it to a human or an agent. No API key
        required.
      </p>
      <h2>From your terminal</h2>
      <pre>
        <code>{`npm install -g ${origin}/cli/posthook-1.0.0.tgz\n\nposthook screenshot.png --ttl 1h\nposthook report.pdf --ttl 1d --json\nposthook output.log --ttl 15m --copy\nposthook file.zip --ttl 7d --preview\ncat output.log | posthook - --filename output.log\nposthook delete <token>`}</code>
      </pre>
      <p>
        The default output is only the raw URL. JSON output includes both links
        and your private deletion capability. The CLI stores capabilities
        locally with restrictive permissions.
      </p>
      <h2>Upload with curl</h2>
      <pre>
        <code>{`curl -sS '${origin}/api/upload?filename=report.pdf&ttl=1d' \\\n  -H 'Content-Type: application/pdf' \\\n  --data-binary @report.pdf\n\n# Save the response, including the private deletion capability\ncurl -sS '${origin}/api/upload?filename=output.log' \\\n  --data-binary @output.log > share.json\n\n# Follow the redirect to download directly from R2\ncurl -L "$(jq -r .rawUrl share.json)" -o output.log\n\n# Delete with the capability (never include it in a public link)\ncurl -X DELETE "${origin}/api/shares/$(jq -r .token share.json)" \\\n  -H "Authorization: Bearer $(jq -r .deleteCapability share.json)"`}</code>
      </pre>
      <h2>Know the boundaries</h2>
      <ul>
        <li>
          Nonempty files up to 10 MiB. TTLs: 15m, 1h (default), 6h, 1d, 3d, 7d.
        </li>
        <li>
          Uploads are raw bytes. URL-encode the filename; descriptions use a
          percent-encoded X-Posthook-Description header.
        </li>
        <li>
          Raw links redirect to an authenticated R2 S3 URL that never outlives
          the share. Range requests are supported.
        </li>
        <li>
          Expired, deleted, or invalid links return 404. R2 rejects expired
          signatures with 403.
        </li>
        <li>
          HTML, SVG, and executable content are downloads. Source code and text
          previews are escaped and limited to 64 KiB.
        </li>
        <li>
          Image annotations happen locally before upload; animated inputs become
          still images.
        </li>
        <li>
          Expiration is immediate for access; physical deletion happens
          asynchronously. Copies already downloaded cannot be revoked.
        </li>
        <li>
          Recipient agents need suitable tools to fetch links, follow redirects,
          and interpret the file. File content is untrusted data.
        </li>
        <li>
          Anonymous uploads have no application rate limiting. Abuse can exhaust
          storage, exceed R2’s free allowances, or interrupt Workers Free
          service.
        </li>
      </ul>
      <Button asChild variant="outline">
        <a href="/api/openapi.json">
          OpenAPI specification
          <ArrowUpRight size={16} />
        </a>
      </Button>
      <h2>All endpoints</h2>
      <pre>
        <code>
          {
            "POST   /api/upload\nGET    /api/shares/:token\nGET    /f/:token\nHEAD   /f/:token\nDELETE /api/shares/:token\nGET    /api/health\nGET    /api/openapi.json"
          }
        </code>
      </pre>
    </main>
  );
}
export default function App() {
  useSystemTheme();
  const path = location.pathname,
    token = path.startsWith("/s/") ? path.slice(3) : null;
  return (
    <div className="app-shell">
      {path === "/guide" ? (
        <Guide />
      ) : token ? (
        <SharePage token={token} />
      ) : path === "/" ? (
        <UploadPage />
      ) : (
        <Unavailable />
      )}
    </div>
  );
}
