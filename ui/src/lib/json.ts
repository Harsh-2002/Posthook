import type { EventDetail } from './types.ts';

export const MAX_TEXT_PREVIEW = 256 * 1024;
export const MAX_HEX_PREVIEW = 4 * 1024;

export interface JsonToken {
	text: string;
	cls: 'key' | 'string' | 'number' | 'keyword' | 'punct' | 'plain';
}

/** Tokenize JSON text into renderable tokens. Never returns HTML; callers render text nodes. */
export function tokenizeJson(text: string): JsonToken[] {
	const tokens: JsonToken[] = [];
	let i = 0;
	let plain = '';
	const flushPlain = () => {
		if (plain) {
			tokens.push({ text: plain, cls: 'plain' });
			plain = '';
		}
	};
	while (i < text.length) {
		const ch = text[i];
		if (ch === '"') {
			let j = i + 1;
			while (j < text.length) {
				if (text[j] === '\\') j += 2;
				else if (text[j] === '"') {
					j++;
					break;
				} else j++;
			}
			const raw = text.slice(i, j);
			let k = j;
			while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k++;
			flushPlain();
			tokens.push({ text: raw, cls: text[k] === ':' ? 'key' : 'string' });
			i = j;
			continue;
		}
		if (ch === '-' || (ch >= '0' && ch <= '9')) {
			let j = i + 1;
			while (j < text.length && /[0-9eE.+-]/.test(text[j])) j++;
			flushPlain();
			tokens.push({ text: text.slice(i, j), cls: 'number' });
			i = j;
			continue;
		}
		if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === ',' || ch === ':') {
			flushPlain();
			tokens.push({ text: ch, cls: 'punct' });
			i++;
			continue;
		}
		const rest = text.slice(i);
		const kw = /^(true|false|null)\b/.exec(rest);
		if (kw) {
			flushPlain();
			tokens.push({ text: kw[0], cls: 'keyword' });
			i += kw[0].length;
			continue;
		}
		plain += ch;
		i++;
	}
	flushPlain();
	return tokens;
}

export function tryPrettyJson(text: string): { ok: true; pretty: string } | { ok: false } {
	const trimmed = text.trim();
	if (!trimmed) return { ok: false };
	if (trimmed[0] !== '{' && trimmed[0] !== '[') return { ok: false };
	try {
		const value: unknown = JSON.parse(trimmed);
		return { ok: true, pretty: JSON.stringify(value, null, 2) };
	} catch {
		return { ok: false };
	}
}

function base64ToBytes(b64: string): Uint8Array {
	const binary = atob(b64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

function looksBinary(bytes: Uint8Array): boolean {
	const sample = bytes.subarray(0, 1024);
	let control = 0;
	for (const b of sample) {
		if (b === 0) return true;
		if (b < 9 || (b > 13 && b < 32)) control++;
	}
	return control > sample.length * 0.1;
}

export type BodyKind = 'empty' | 'text' | 'binary';

export interface DecodedBody {
	kind: BodyKind;
	fullSize: number;
	/** Full text for utf8 bodies (before preview truncation). */
	text: string | null;
	/** Raw bytes for base64 bodies. */
	bytes: Uint8Array | null;
	base64: string | null;
}

export function decodeEventBody(event: EventDetail): DecodedBody {
	const fullSize = event.body_size ?? 0;
	if (event.body_encoding === 'base64' && event.body_base64) {
		let bytes: Uint8Array;
		try {
			bytes = base64ToBytes(event.body_base64);
		} catch {
			return { kind: 'text', fullSize, text: '', bytes: null, base64: null };
		}
		const ct = (event.content_type || '').toLowerCase();
		const textual = ct.startsWith('text/') || ct.includes('json') || ct.includes('xml');
		if (!textual && looksBinary(bytes)) {
			return { kind: 'binary', fullSize, text: null, bytes, base64: event.body_base64 };
		}
		try {
			const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
			return { kind: 'text', fullSize, text, bytes, base64: event.body_base64 };
		} catch {
			return { kind: 'binary', fullSize, text: null, bytes, base64: event.body_base64 };
		}
	}
	const text = event.body_text ?? '';
	if (fullSize === 0 && text.length === 0) {
		return { kind: 'empty', fullSize: 0, text: '', bytes: null, base64: null };
	}
	return { kind: 'text', fullSize, text, bytes: null, base64: null };
}

export function bytesToBase64Export(bytes: Uint8Array): string {
	return bytesToBase64(bytes);
}

/** Render up to `limit` bytes as a classic 16-column hex dump. */
export function hexDump(bytes: Uint8Array, limit: number = MAX_HEX_PREVIEW): string {
	const slice = bytes.subarray(0, limit);
	const lines: string[] = [];
	for (let offset = 0; offset < slice.length; offset += 16) {
		const row = slice.subarray(offset, offset + 16);
		const hex = Array.from(row)
			.map((b) => b.toString(16).padStart(2, '0'))
			.join(' ')
			.padEnd(47, ' ');
		let ascii = '';
		for (const b of row) ascii += b >= 32 && b < 127 ? String.fromCharCode(b) : '.';
		lines.push(`${offset.toString(16).padStart(8, '0')}  ${hex}  |${ascii}|`);
	}
	return lines.join('\n');
}

/** Escape control characters so header/query values stay visible as text. */
export function visibleControls(value: string): string {
	let out = '';
	for (const ch of value) {
		const code = ch.codePointAt(0) ?? 0;
		if (ch === '\n') out += '\\n';
		else if (ch === '\r') out += '\\r';
		else if (ch === '\t') out += '\\t';
		else if (code < 32 || code === 127) out += `\\u${code.toString(16).padStart(4, '0')}`;
		else out += ch;
	}
	return out;
}

export function truncateText(
	text: string,
	limit: number = MAX_TEXT_PREVIEW
): { text: string; truncated: boolean } {
	if (text.length <= limit) return { text, truncated: false };
	return { text: text.slice(0, limit), truncated: true };
}

export function parseHeadersJson(json: string | null): [string, string][] {
	if (!json) return [];
	try {
		const value: unknown = JSON.parse(json);
		if (Array.isArray(value)) {
			return value
				.filter((entry): entry is [unknown, unknown] => Array.isArray(entry) && entry.length >= 2)
				.map((entry) => [String(entry[0]), String(entry[1])]);
		}
		if (value && typeof value === 'object') {
			return Object.entries(value as Record<string, unknown>).flatMap(([key, v]) =>
				Array.isArray(v)
					? v.map((item) => [key, String(item)] as [string, string])
					: [[key, String(v)] as [string, string]]
			);
		}
	} catch {
		// ignore malformed snapshots
	}
	return [];
}

export function parseQueryString(query: string): [string, string][] {
	const clean = query.startsWith('?') ? query.slice(1) : query;
	if (!clean) return [];
	const out: [string, string][] = [];
	for (const part of clean.split('&')) {
		if (!part) continue;
		const eq = part.indexOf('=');
		const rawKey = eq === -1 ? part : part.slice(0, eq);
		const rawValue = eq === -1 ? '' : part.slice(eq + 1);
		try {
			out.push([
				decodeURIComponent(rawKey.replace(/\+/g, ' ')),
				decodeURIComponent(rawValue.replace(/\+/g, ' '))
			]);
		} catch {
			out.push([rawKey, rawValue]);
		}
	}
	return out;
}
