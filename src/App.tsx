import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Upload,
  ClipboardPaste,
  Copy,
  Check,
  Link2,
  Clock3,
  ShieldCheck,
  Terminal,
  Sun,
  Moon,
  Monitor,
  Download,
  Trash2,
  Plus,
  Pencil,
  X,
  Loader2,
  AlertCircle,
  ChevronRight,
} from "lucide-react";
import { Button } from "./components/ui/button";
import Preview, { FileIcon, localKind } from "./components/Preview";
import {
  MAX_BYTES,
  TTL_OPTIONS,
  formatBytes,
  remaining,
  type Share,
  type UploadResult,
  type PromptIntent,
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
function getTheme() {
  try {
    return localStorage.getItem("posthook-theme") || "system";
  } catch {
    return "system";
  }
}
function Theme() {
  const [theme, setTheme] = useState(getTheme);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "dark" || (theme === "system" && mq.matches),
      );
    apply();
    mq.addEventListener("change", apply);
    try {
      localStorage.setItem("posthook-theme", theme);
    } catch {}
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  return (
    <div className="theme-switch" aria-label="Color theme">
      {[
        { id: "light", Icon: Sun },
        { id: "system", Icon: Monitor },
        { id: "dark", Icon: Moon },
      ].map(({ id, Icon }) => (
        <button
          key={id}
          aria-label={`${id} theme`}
          title={`${id[0].toUpperCase() + id.slice(1)} theme`}
          aria-pressed={theme === id}
          onClick={() => setTheme(id)}
        >
          <Icon size={15} />
        </button>
      ))}
    </div>
  );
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
    [],
  );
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
  const [intent, setIntent] = useState<PromptIntent>("inspect");
  return (
    <div className="share-links">
      <div className="link-field">
        <label htmlFor="raw-url">
          Raw file link<span>For agents, embeds & downloads</span>
        </label>
        <div>
          <input
            id="raw-url"
            readOnly
            value={share.rawUrl}
            onFocus={(e) => e.target.select()}
          />
          <CopyButton compact label="Copy raw URL" value={share.rawUrl} />
        </div>
      </div>
      <div className="link-field">
        <label htmlFor="preview-url">
          Preview link<span>For a human on the other end</span>
        </label>
        <div>
          <input
            id="preview-url"
            readOnly
            value={share.previewUrl}
            onFocus={(e) => e.target.select()}
          />
          <CopyButton
            compact
            label="Copy preview URL"
            value={share.previewUrl}
          />
        </div>
      </div>
      <div className="copy-row">
        <CopyButton label="Copy Markdown" value={share.markdown} />
        <CopyButton label="Copy for AI" value={share.aiPrompts[intent]} />
        <select
          aria-label="AI prompt task"
          value={intent}
          onChange={(e) => setIntent(e.target.value as PromptIntent)}
        >
          <option value="inspect">Inspect / Explain</option>
          <option value="debug">Debug / Implement</option>
          <option value="review">Summarize / Review</option>
        </select>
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
function Header() {
  return (
    <header className="site-header">
      <a className="brand" href="/" aria-label="Posthook home">
        <span className="brand-mark">
          <ArrowUpRight size={22} />
        </span>
        posthook<span className="brand-period">.</span>
      </a>
      <nav>
        <a href="/guide" className="docs-link">
          API & CLI
          <ArrowUpRight size={14} />
        </a>
        <Theme />
      </nav>
    </header>
  );
}
function Footer() {
  return (
    <footer className="site-footer">
      <span>Small files. Shared context.</span>
      <span>Anonymous · Temporary · Up to 10 MiB</span>
    </footer>
  );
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
    [description, setDescription] = useState(""),
    [result, setResult] = useState<UploadResult | null>(null),
    [progress, setProgress] = useState(0),
    [status, setStatus] = useState<
      "idle" | "uploading" | "processing" | "done" | "deleted"
    >("idle"),
    [error, setError] = useState(""),
    [dragging, setDragging] = useState(false),
    [annotating, setAnnotating] = useState(false),
    [deleting, setDeleting] = useState(false),
    [url, setUrl] = useState<string | undefined>();
  const input = useRef<HTMLInputElement>(null),
    xhr = useRef<XMLHttpRequest | null>(null),
    generation = useRef(0);
  const now = useNow();
  const kind = file ? localKind(file) : "binary";
  const expired = result && Date.parse(result.expiresAt) <= now;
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
      generation.current++;
      xhr.current?.abort();
    },
    [],
  );
  function choose(next: File) {
    generation.current++;
    xhr.current?.abort();
    setResult(null);
    setStatus("idle");
    setProgress(0);
    setError("");
    setAnnotating(false);
    setFile(null);
    if (!next.size) {
      setError("Choose a nonempty file.");
      return;
    }
    if (next.size > MAX_BYTES) {
      setError(
        `${next.name} is ${formatBytes(next.size)}. The maximum is 10 MiB. Choose a smaller file.`,
      );
      return;
    }
    setFile(next);
  }
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const next = event.clipboardData?.files[0];
      if (next) {
        event.preventDefault();
        choose(next);
      }
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);
  async function paste() {
    setError("");
    try {
      if (!navigator.clipboard?.read) throw Error();
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((x) => !x.startsWith("text/"));
        if (type) {
          const blob = await item.getType(type);
          choose(
            new File(
              [blob],
              `clipboard-${Date.now()}.${type.split("/")[1]?.replace("jpeg", "jpg") || "bin"}`,
              { type },
            ),
          );
          return;
        }
      }
      setError(
        "No file found in the clipboard. Copy an image or use Choose file.",
      );
    } catch {
      setError(
        "Clipboard access is unavailable. Press Ctrl/⌘ + V to paste a copied image, or use Choose file.",
      );
    }
  }
  function reset() {
    generation.current++;
    xhr.current?.abort();
    setFile(null);
    setResult(null);
    setDescription("");
    setError("");
    setStatus("idle");
    setProgress(0);
    setAnnotating(false);
    if (input.current) input.current.value = "";
  }
  function upload() {
    if (!file) return;
    setError("");
    setResult(null);
    setStatus("uploading");
    setProgress(0);
    const current = ++generation.current;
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
    request.setRequestHeader(
      "X-Posthook-Description",
      encodeURIComponent(description),
    );
    request.timeout = 120000;
    request.upload.onprogress = (e) => {
      if (current === generation.current && e.lengthComputable)
        setProgress(Math.round((e.loaded / e.total) * 100));
    };
    request.upload.onload = () => {
      if (current === generation.current) setStatus("processing");
    };
    request.onload = () => {
      if (current !== generation.current) return;
      try {
        const body = JSON.parse(request.responseText);
        if (request.status !== 201)
          throw Error(
            body.error?.message || "The upload failed. Please try again.",
          );
        setResult(body);
        setStatus("done");
        setProgress(100);
      } catch (e) {
        setError((e as Error).message);
        setStatus("idle");
      }
    };
    request.onerror = () => {
      if (current === generation.current) {
        setError(
          "The upload could not reach Posthook. Check your connection and try again.",
        );
        setStatus("idle");
      }
    };
    request.ontimeout = () => {
      if (current === generation.current) {
        setError("The upload timed out. Please try again.");
        setStatus("idle");
      }
    };
    request.send(file);
  }
  async function remove() {
    if (!result) return;
    const current = generation.current;
    setDeleting(true);
    setError("");
    try {
      const response = await fetch(`/api/shares/${result.token}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${result.deleteCapability}` },
      });
      if (response.status !== 204)
        throw Error(
          ((await response.json()) as { error?: { message?: string } }).error
            ?.message || "Deletion failed. Try again.",
        );
      if (current === generation.current) {
        setStatus("deleted");
        setResult(null);
        setFile(null);
      }
    } catch (e) {
      if (current === generation.current) setError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }
  const busy = status === "uploading" || status === "processing";
  return (
    <main>
      <section className="intro">
        <div>
          <h1>
            Files for the next step<span>.</span>
          </h1>
          <p>
            A screenshot for your AI. A report for your team.
            <br className="desktop-break" /> One link, just long enough.
          </p>
        </div>
        <div className="intro-note">
          <ShieldCheck size={17} />
          <span>
            No account.
            <br />
            No permanent footprint.
          </span>
        </div>
      </section>
      <div className="workspace">
        <section className="upload-panel" aria-labelledby="upload-heading">
          <div className="panel-heading">
            <h2 id="upload-heading">Create a share</h2>
            <span className="limit-label">10 MiB max</span>
          </div>
          <input
            ref={input}
            id="file-input"
            type="file"
            className="sr-only"
            aria-label="Choose a file to share"
            onChange={(e) => {
              if (e.target.files?.[0]) choose(e.target.files[0]);
              e.target.value = "";
            }}
          />
          <div
            className={`dropzone ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`}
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
              const next = e.dataTransfer.files[0];
              if (next) choose(next);
            }}
          >
            {file ? (
              <>
                <div className="selected-file">
                  <FileIcon kind={kind} size={28} />
                  <div>
                    <strong>{file.name}</strong>
                    <span>{formatBytes(file.size)} · Ready to share</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove selected file"
                    onClick={reset}
                  >
                    <X size={16} />
                  </Button>
                </div>
                <div className="selected-actions">
                  <Button
                    variant="outline"
                    onClick={() => input.current?.click()}
                  >
                    Change file
                  </Button>
                  {kind === "image" && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => setAnnotating(true)}
                    >
                      <Pencil size={15} />
                      Annotate
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="upload-symbol">
                  <Upload size={28} strokeWidth={1.4} />
                </div>
                <h3>Drop something here.</h3>
                <p>Any file. An image, a document, a little context.</p>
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
              </>
            )}
          </div>
          <div className="field">
            <label htmlFor="ttl">
              <Clock3 size={15} />
              Link lifetime
            </label>
            <select
              id="ttl"
              value={ttl}
              disabled={busy}
              onChange={(e) => setTtl(e.target.value)}
            >
              {TTL_OPTIONS.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                  {x.value === "1h" ? " · default" : ""}
                </option>
              ))}
            </select>
            <p>Automatically expires. You can delete it sooner.</p>
          </div>
          <div className="field">
            <label htmlFor="description">
              Image / File Description<span>Optional</span>
            </label>
            <textarea
              id="description"
              value={description}
              disabled={busy}
              rows={2}
              placeholder="What should the person or agent look for?"
              onChange={(e) => setDescription(e.target.value)}
              maxLength={512}
            />
          </div>
          {busy && (
            <div className="progress-area" aria-live="polite">
              <div>
                <span>
                  {status === "processing"
                    ? "Securing your share…"
                    : "Uploading your file…"}
                </span>
                <span>
                  {status === "processing" ? "Processing" : `${progress}%`}
                </span>
              </div>
              <progress
                aria-label="Upload progress"
                max={100}
                value={progress}
              />
            </div>
          )}
          {error && (
            <div className="error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}
          <Button
            className="upload-submit"
            disabled={!file || busy}
            onClick={upload}
          >
            {busy ? (
              <Loader2 size={17} className="spin" />
            ) : (
              <Link2 size={17} />
            )}{" "}
            {busy ? "Creating your link…" : "Create share link"}{" "}
            {!busy && <ArrowRight size={17} />}
          </Button>
          <p className="upload-note">
            Public uploads. Anyone with your link can access the file.
          </p>
        </section>
        <section
          className={`result-panel ${result ? "populated" : ""}`}
          aria-labelledby="result-heading"
        >
          <div className="panel-heading">
            <h2 id="result-heading">
              {result
                ? "Your handoff is ready"
                : file
                  ? "A look before you share"
                  : "The other end of the link"}
            </h2>
            {result ? (
              <span className="status-pill">
                <span />
                Live share
              </span>
            ) : (
              <span className="preview-label">Preview</span>
            )}
          </div>
          {expired ? (
            <Unavailable />
          ) : result ? (
            <>
              <div className="result-file-header">
                <FileIcon kind={result.previewKind} size={20} />
                <strong>{result.filename}</strong>
                <span>{formatBytes(result.size)}</span>
              </div>
              <Preview
                kind={result.previewKind}
                url={result.rawUrl}
                name={result.filename}
                size={result.size}
              />
              <FileMeta share={result} now={now} />
              <Links share={result} />
              <div className="result-actions">
                <Button asChild variant="outline">
                  <a href={`${result.rawUrl}?download=1`}>
                    <Download size={16} />
                    Download
                  </a>
                </Button>
                <Button
                  variant="ghost"
                  className="delete-button"
                  disabled={deleting}
                  onClick={remove}
                >
                  {deleting ? (
                    <Loader2 className="spin" size={16} />
                  ) : (
                    <Trash2 size={16} />
                  )}
                  Delete share
                </Button>
                <Button variant="ghost" onClick={reset}>
                  <Plus size={16} />
                  New share
                </Button>
              </div>
              <p className="fine-print capability-note">
                Only this tab has the deletion capability. Keep it open if you
                may want to delete early.
              </p>
            </>
          ) : file ? (
            <>
              <div className="result-file-header">
                <FileIcon kind={kind} size={20} />
                <strong>{file.name}</strong>
                <span>{formatBytes(file.size)}</span>
              </div>
              <Preview
                kind={kind}
                url={url}
                localFile={file}
                name={file.name}
                size={file.size}
              />
              <div className="before-share-note">
                <ShieldCheck size={16} />
                <p>
                  Your file is still on your device.
                  <br />
                  Create a share link when you’re ready.
                </p>
              </div>
            </>
          ) : (
            <div className="empty-result">
              <div className="handoff-visual" aria-hidden="true">
                <div className="visual-file">
                  <span />
                  <span />
                  <span />
                </div>
                <div className="visual-connector">
                  <span />
                  <ArrowRight size={18} />
                  <span />
                </div>
                <div className="visual-link">
                  <Link2 size={23} />
                </div>
              </div>
              <h3>A file becomes a conversation.</h3>
              <p>
                Your preview, share links, and copy-ready
                <br className="desktop-break" /> AI prompts will appear here.
              </p>
              <div className="workflow-example">
                <Terminal size={16} />
                <code>posthook screenshot.png --ttl 1h</code>
              </div>
              {status === "deleted" && (
                <p className="deleted-note" role="status">
                  <Check size={16} />
                  Share deleted. Start a new handoff.
                </p>
              )}
            </div>
          )}
        </section>
      </div>
      <section className="how-it-works">
        <div>
          <Upload size={17} />
          <span>Upload anything</span>
          <small>Images, code, documents & more</small>
        </div>
        <ChevronRight size={15} />
        <div>
          <Link2 size={17} />
          <span>Share one link</span>
          <small>Made for humans and agents</small>
        </div>
        <ChevronRight size={15} />
        <div>
          <Clock3 size={17} />
          <span>Let it expire</span>
          <small>From 15 minutes to 7 days</small>
        </div>
      </section>
      {annotating && file && (
        <Suspense
          fallback={<div className="loading">Loading annotation tools…</div>}
        >
          <AnnotationEditor
            file={file}
            onClose={() => setAnnotating(false)}
            onApply={(next) => {
              choose(next);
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
  const path = location.pathname,
    token = path.startsWith("/s/") ? path.slice(3) : null;
  return (
    <div className="app-shell">
      <Header />
      {path === "/guide" ? (
        <Guide />
      ) : token ? (
        <SharePage token={token} />
      ) : path === "/" ? (
        <UploadPage />
      ) : (
        <Unavailable />
      )}
      <Footer />
    </div>
  );
}
