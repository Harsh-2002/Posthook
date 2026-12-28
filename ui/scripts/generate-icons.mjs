// Generates the raster app icons from the "Fork" mark geometry without external image tools.
import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';

const INK = [20, 25, 28];
const PAPER = [250, 249, 245];
const ACCENT = [255, 152, 98];

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();

function crc32(buf) {
	let c = 0xffffffff;
	for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
	const len = Buffer.alloc(4);
	len.writeUInt32BE(data.length);
	const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(body));
	return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
	const stride = width * 4;
	const raw = Buffer.alloc((stride + 1) * height);
	for (let y = 0; y < height; y++) {
		raw[y * (stride + 1)] = 0;
		rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
	}
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8;
	ihdr[9] = 6;
	const png = Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', ihdr),
		chunk('IDAT', deflateSync(raw, { level: 9 })),
		chunk('IEND', Buffer.alloc(0))
	]);
	return png;
}

function distToSegment(px, py, ax, ay, bx, by) {
	const dx = bx - ax;
	const dy = by - ay;
	const l2 = dx * dx + dy * dy;
	let t = l2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / l2;
	t = Math.max(0, Math.min(1, t));
	const cx = ax + t * dx;
	const cy = ay + t * dy;
	return Math.hypot(px - cx, py - cy);
}

function cubicPoints(p0, c1, c2, p3, steps = 20) {
	const pts = [];
	for (let i = 0; i <= steps; i++) {
		const t = i / steps;
		const u = 1 - t;
		const a = u * u * u;
		const b = 3 * u * u * t;
		const c = 3 * u * t * t;
		const d = t * t * t;
		pts.push([
			a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0],
			a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1]
		]);
	}
	return pts;
}

// Mark geometry in the 24x24 grid; stroke width 2.25, round caps.
const STROKES = [
	[
		[12, 6],
		[12, 12]
	],
	cubicPoints([12, 12], [12, 15.75], [4.5, 15.25], [4.5, 19.5]),
	cubicPoints([12, 12], [12, 15.75], [19.5, 15.25], [19.5, 19.5])
];

const ROUND_RECTS = [
	{ x: 8.5, y: 2, w: 7, h: 4, rx: 1, color: ACCENT },
	{ x: 2.25, y: 19.5, w: 4.5, h: 2.5, rx: 1, color: PAPER },
	{ x: 17.25, y: 19.5, w: 4.5, h: 2.5, rx: 1, color: PAPER }
];

function inRoundRect(px, py, r) {
	const cx = r.x + r.w / 2;
	const cy = r.y + r.h / 2;
	const qx = Math.abs(px - cx) - (r.w / 2 - r.rx);
	const qy = Math.abs(py - cy) - (r.h / 2 - r.rx);
	const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
	const inside = Math.min(Math.max(qx, qy), 0);
	return outside + inside - r.rx <= 0;
}

function sampleMark(gx, gy) {
	for (const r of ROUND_RECTS) if (inRoundRect(gx, gy, r)) return r.color;
	for (const poly of STROKES) {
		for (let i = 0; i < poly.length - 1; i++) {
			const [ax, ay] = poly[i];
			const [bx, by] = poly[i + 1];
			if (distToSegment(gx, gy, ax, ay, bx, by) <= 1.125) return PAPER;
		}
	}
	return null;
}

function render(size, { maskable = false, rounded = true } = {}) {
	const ss = 4;
	const out = Buffer.alloc(size * size * 4);
	const bgRadius = size * 0.22;
	const scale = (maskable ? 0.56 : 0.72) * size; // mark grid size in px
	const offset = (size - scale) / 2;
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			let r = 0,
				g = 0,
				b = 0,
				a = 0;
			for (let sy = 0; sy < ss; sy++) {
				for (let sx = 0; sx < ss; sx++) {
					const px = x + (sx + 0.5) / ss;
					const py = y + (sy + 0.5) / ss;
					let color = null;
					// rounded background mask
					let bgAlpha = 1;
					if (rounded) {
						const qx = Math.abs(px - size / 2) - (size / 2 - bgRadius);
						const qy = Math.abs(py - size / 2) - (size / 2 - bgRadius);
						const d =
							Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
							Math.min(Math.max(qx, qy), 0) -
							bgRadius;
						bgAlpha = d <= 0 ? 1 : 0;
					}
					if (bgAlpha) color = INK;
					if (bgAlpha) {
						const gx = ((px - offset) / scale) * 24;
						const gy = ((py - offset) / scale) * 24;
						const mark = sampleMark(gx, gy);
						if (mark) color = mark;
					}
					if (color) {
						r += color[0];
						g += color[1];
						b += color[2];
						a += 1;
					}
				}
			}
			const i = (y * size + x) * 4;
			if (a > 0) {
				out[i] = Math.round(r / a);
				out[i + 1] = Math.round(g / a);
				out[i + 2] = Math.round(b / a);
				out[i + 3] = Math.round((a / (ss * ss)) * 255);
			}
		}
	}
	return encodePng(size, size, out);
}

await mkdir(new URL('../static/icons/', import.meta.url), { recursive: true });
const targets = [
	['favicon-32.png', 32, { rounded: true }],
	['apple-touch-icon.png', 180, { rounded: false }],
	['icons/icon-192.png', 192, { rounded: true }],
	['icons/icon-512.png', 512, { rounded: true }],
	['icons/icon-maskable-512.png', 512, { maskable: true, rounded: false }]
];
for (const [name, size, opts] of targets) {
	await writeFile(new URL('../static/' + name, import.meta.url), render(size, opts));
	console.log(`wrote static/${name} (${size}x${size})`);
}
