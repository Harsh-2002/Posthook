import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import {
  ArrowUpRight,
  Highlighter,
  Pencil,
  RectangleHorizontal,
  Undo2,
  Redo2,
  Trash2,
  Check,
  Loader2,
} from "lucide-react";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { MAX_BYTES, formatBytes } from "../../shared/contracts";
type Tool = "pen" | "highlight" | "arrow" | "rectangle";
type Point = { x: number; y: number };
type Mark = { tool: Tool; color: string; width: number; points: Point[] };
export default function AnnotationEditor({
  file,
  onApply,
  onClose,
}: {
  file: File;
  onApply: (file: File) => void;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    bitmap = useRef<ImageBitmap | null>(null),
    draft = useRef<Mark | null>(null),
    cursor = useRef<Point>({ x: 0.5, y: 0.5 });
  const [size, setSize] = useState({ width: 0, height: 0 }),
    [marks, setMarks] = useState<Mark[]>([]),
    [redo, setRedo] = useState<Mark[]>([]),
    [tool, setTool] = useState<Tool>("pen"),
    [color, setColor] = useState("#ef4444"),
    [width, setWidth] = useState(4),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [format, setFormat] = useState("image/png"),
    [resolution, setResolution] = useState("original"),
    [quality, setQuality] = useState(0.85);
  useEffect(() => {
    let ignore = false;
    createImageBitmap(file)
      .then((img) => {
        if (ignore) {
          img.close();
          return;
        }
        bitmap.current = img;
        setSize({ width: img.width, height: img.height });
      })
      .catch(() =>
        setError(
          "This browser cannot decode the image for editing. You can still upload the original.",
        ),
      );
    return () => {
      ignore = true;
      bitmap.current?.close();
      bitmap.current = null;
    };
  }, [file]);
  function paint(target: HTMLCanvasElement, all: Mark[], jpeg = false) {
    const ctx = target.getContext("2d")!;
    ctx.clearRect(0, 0, target.width, target.height);
    if (jpeg) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, target.width, target.height);
    }
    if (bitmap.current)
      ctx.drawImage(bitmap.current, 0, 0, target.width, target.height);
    for (const m of all) {
      ctx.save();
      ctx.strokeStyle = m.color;
      ctx.lineWidth = (m.width * target.width) / 1000;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.globalAlpha = m.tool === "highlight" ? 0.3 : 1;
      if (m.tool === "highlight") ctx.lineWidth *= 5;
      const points = m.points.map((p) => ({
          x: p.x * target.width,
          y: p.y * target.height,
        })),
        a = points[0],
        b = points.at(-1)!;
      if (!a) {
        ctx.restore();
        continue;
      }
      ctx.beginPath();
      if (m.tool === "rectangle") {
        ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
      } else {
        ctx.moveTo(a.x, a.y);
        for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
        if (points.length === 1) ctx.lineTo(a.x + 0.1, a.y + 0.1);
      }
      ctx.stroke();
      if (m.tool === "arrow") {
        const angle = Math.atan2(b.y - a.y, b.x - a.x),
          length = (18 * target.width) / 1000;
        ctx.beginPath();
        ctx.moveTo(
          b.x - length * Math.cos(angle - 0.5),
          b.y - length * Math.sin(angle - 0.5),
        );
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(
          b.x - length * Math.cos(angle + 0.5),
          b.y - length * Math.sin(angle + 0.5),
        );
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  useEffect(() => {
    if (canvas.current && size.width) {
      const ratio = Math.min(1, 1600 / Math.max(size.width, size.height));
      canvas.current.width = Math.round(size.width * ratio);
      canvas.current.height = Math.round(size.height * ratio);
      paint(canvas.current, marks);
    }
  }, [marks, size]);
  function point(e: PointerEvent<HTMLCanvasElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (!size.width || saving) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    draft.current = { tool, color, width, points: [point(e)] };
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const m = draft.current;
    if (!m) return;
    const p = point(e);
    if (m.tool === "arrow" || m.tool === "rectangle")
      m.points = [m.points[0], p];
    else if (m.points.length < 20000) m.points.push(p);
    paint(e.currentTarget, [...marks, m]);
  }
  function up(e: PointerEvent<HTMLCanvasElement>) {
    if (!draft.current) return;
    const m = draft.current;
    draft.current = null;
    setMarks((old) => [...old, m]);
    setRedo([]);
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
  }
  function keyboard(e: KeyboardEvent<HTMLCanvasElement>) {
    if (!size.width || saving) return;
    const steps: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const step = steps[e.key];
    if (!step && ![" ", "Enter", "Escape"].includes(e.key)) return;
    e.preventDefault();
    if (step) {
      const n = e.shiftKey ? 0.05 : 0.01;
      cursor.current = {
        x: Math.max(0, Math.min(1, cursor.current.x + step.x * n)),
        y: Math.max(0, Math.min(1, cursor.current.y + step.y * n)),
      };
      if (draft.current) {
        const m = draft.current;
        if (m.tool === "arrow" || m.tool === "rectangle")
          m.points = [m.points[0], { ...cursor.current }];
        else if (m.points.length < 20000) m.points.push({ ...cursor.current });
      }
    } else if (e.key === " " && !draft.current) {
      draft.current = { tool, color, width, points: [{ ...cursor.current }] };
    } else if (e.key === "Enter" && draft.current) {
      const mark = draft.current;
      setMarks((old) => [...old, mark]);
      draft.current = null;
      setRedo([]);
    } else if (e.key === "Escape") {
      draft.current = null;
    }
    paint(e.currentTarget, [
      ...marks,
      ...(draft.current ? [draft.current] : []),
    ]);
    const ctx = e.currentTarget.getContext("2d")!,
      x = cursor.current.x * e.currentTarget.width,
      y = cursor.current.y * e.currentTarget.height;
    ctx.save();
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 8, y);
    ctx.lineTo(x + 8, y);
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x, y + 8);
    ctx.stroke();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
  async function apply() {
    if (!bitmap.current) return;
    setSaving(true);
    setError("");
    try {
      const max =
          resolution === "original"
            ? Math.max(size.width, size.height)
            : Number(resolution),
        ratio = Math.min(1, max / Math.max(size.width, size.height));
      const w = Math.round(size.width * ratio),
        h = Math.round(size.height * ratio);
      if (w * h > 16_777_216 || w > 8192 || h > 8192)
        throw Error(
          "Choose a smaller resolution below to keep image editing within browser memory limits.",
        );
      const out = document.createElement("canvas");
      out.width = w;
      out.height = h;
      paint(out, marks, format === "image/jpeg");
      const blob = await new Promise<Blob>((resolve, reject) =>
        out.toBlob(
          (b) =>
            b
              ? resolve(b)
              : reject(
                  Error(
                    "The browser could not export this image. Try a smaller resolution.",
                  ),
                ),
          format,
          quality,
        ),
      );
      out.width = 0;
      out.height = 0;
      if (blob.size > MAX_BYTES)
        throw Error(
          `The edited image is ${formatBytes(blob.size)}. Choose JPEG or a smaller resolution, then apply again.`,
        );
      onApply(
        new File(
          [blob],
          file.name.replace(/\.[^.]+$/, "") +
            "-annotated." +
            (format === "image/jpeg" ? "jpg" : "png"),
          { type: format },
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const tools = [
    { id: "pen", Icon: Pencil, label: "Pen" },
    { id: "highlight", Icon: Highlighter, label: "Highlighter" },
    { id: "arrow", Icon: ArrowUpRight, label: "Arrow" },
    { id: "rectangle", Icon: RectangleHorizontal, label: "Rectangle" },
  ] as const;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent
        className="annotation-dialog"
        showCloseButton={false}
        onKeyDown={(e) => {
          if (
            (e.metaKey || e.ctrlKey) &&
            e.key.toLowerCase() === "z" &&
            !saving &&
            !(e.target instanceof HTMLInputElement)
          ) {
            e.preventDefault();
            if (e.shiftKey && redo.length) {
              setMarks((m) => [...m, redo.at(-1)!]);
              setRedo((r) => r.slice(0, -1));
            } else if (!e.shiftKey && marks.length) {
              setRedo((r) => [...r, marks.at(-1)!]);
              setMarks((m) => m.slice(0, -1));
            }
          }
        }}
      >
        <DialogTitle>Edit image</DialogTitle>
        <DialogDescription className="sr-only">
          Draw on the image, then save your changes before sharing.
        </DialogDescription>
        <div
          className="annotation-toolbar"
          role="toolbar"
          aria-label="Annotation tools"
        >
          <div className="annotation-tools">
            {tools.map(({ id, Icon, label }) => (
              <Button
                key={id}
                variant={tool === id ? "default" : "outline"}
                aria-label={label}
                title={label}
                aria-pressed={tool === id}
                onClick={() => setTool(id)}
              >
                <Icon size={16} />
                <span>{label}</span>
              </Button>
            ))}
          </div>
          <div className="annotation-history">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Undo"
              disabled={!marks.length}
              onClick={() => {
                setRedo((r) => [...r, marks.at(-1)!]);
                setMarks((m) => m.slice(0, -1));
              }}
            >
              <Undo2 size={18} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Redo"
              disabled={!redo.length}
              onClick={() => {
                setMarks((m) => [...m, redo.at(-1)!]);
                setRedo((r) => r.slice(0, -1));
              }}
            >
              <Redo2 size={18} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Clear annotations"
              disabled={!marks.length}
              onClick={() => {
                setMarks([]);
                setRedo([]);
              }}
            >
              <Trash2 size={18} />
            </Button>
          </div>
        </div>
        <div className="annotation-settings">
          <label className="color-control">
            Color
            <input
              type="color"
              aria-label="Annotation color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
          <label className="width-control">
            Width
            <input
              type="range"
              aria-label="Stroke width"
              min="2"
              max="14"
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="annotation-stage">
          {!size.width && !error ? (
            <Loader2 className="spin" />
          ) : (
            <canvas
              ref={canvas}
              aria-label="Image annotation canvas"
              tabIndex={0}
              aria-describedby="annotation-keyboard-help"
              onKeyDown={keyboard}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            />
          )}
        </div>
        <details className="editor-advanced">
          <summary>Export settings</summary>
          <div className="export-controls">
            <label>
              Format
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                <option value="image/png">PNG · lossless</option>
                <option value="image/jpeg">JPEG · smaller file</option>
              </select>
            </label>
            <label>
              Resolution
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
              >
                <option value="original">Original size</option>
                <option value="4096">Up to 4096 px</option>
                <option value="2048">Up to 2048 px</option>
                <option value="1024">Up to 1024 px</option>
              </select>
            </label>
            {format === "image/jpeg" && (
              <label>
                Quality
                <input
                  type="range"
                  min=".3"
                  max="1"
                  step=".05"
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                />
              </label>
            )}
          </div>
        </details>
        <p id="annotation-keyboard-help" className="sr-only">
          Animated images become a still image. Focus the canvas: arrow keys
          move, Space starts a mark, Enter finishes, Escape cancels. Hold Shift
          to move faster.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="editor-bottom">
          <span>Draw on the image to annotate.</span>
          <div className="dialog-actions">
            <Button variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button
              className="editor-save"
              data-disabled={!size.width || saving}
              disabled={!size.width || saving}
              onClick={apply}
            >
              {saving ? (
                <Loader2 className="spin" size={16} />
              ) : (
                <Check size={16} />
              )}
              Save changes
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
