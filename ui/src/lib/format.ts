import type { DeliveryStatus, SignatureState, TimestampDisplay } from './types.ts';

function pad(value: number, length = 2): string {
	return String(value).padStart(length, '0');
}

function parts(ms: number, display: TimestampDisplay) {
	const d = new Date(ms);
	if (display === 'utc') {
		return {
			year: d.getUTCFullYear(),
			month: d.getUTCMonth() + 1,
			day: d.getUTCDate(),
			hour: d.getUTCHours(),
			minute: d.getUTCMinutes(),
			second: d.getUTCSeconds(),
			ms: d.getUTCMilliseconds(),
			offsetMinutes: 0
		};
	}
	return {
		year: d.getFullYear(),
		month: d.getMonth() + 1,
		day: d.getDate(),
		hour: d.getHours(),
		minute: d.getMinutes(),
		second: d.getSeconds(),
		ms: d.getMilliseconds(),
		offsetMinutes: -d.getTimezoneOffset()
	};
}

export function zoneLabel(ms: number, display: TimestampDisplay): string {
	if (display === 'utc') return 'UTC';
	const offset = -new Date(ms).getTimezoneOffset();
	const sign = offset >= 0 ? '+' : '-';
	const abs = Math.abs(offset);
	return `GMT${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Absolute timestamp: "2026-12-28 14:32:10" (with optional ".482" and zone). */
export function formatAbsolute(
	ms: number,
	display: TimestampDisplay = 'local',
	options: { zone?: boolean; millis?: boolean } = {}
): string {
	const p = parts(ms, display);
	let out = `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
	if (options.millis) out += `.${pad(p.ms, 3)}`;
	if (options.zone) out += ` ${zoneLabel(ms, display)}`;
	return out;
}

export function formatClock(ms: number, display: TimestampDisplay = 'local'): string {
	const p = parts(ms, display);
	return `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

export function formatDate(ms: number, display: TimestampDisplay = 'local'): string {
	const p = parts(ms, display);
	return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Compact relative time: "just now", "12s ago", "in 2m", "in 1h 5m". */
export function formatRelative(ms: number, now: number = Date.now()): string {
	const diff = ms - now;
	const abs = Math.abs(diff);
	if (abs < 5000) return diff >= 0 ? 'in a moment' : 'just now';
	const future = diff > 0;
	let value: string;
	if (abs < 60_000) value = `${Math.round(abs / 1000)}s`;
	else if (abs < 3_600_000) value = `${Math.floor(abs / 60_000)}m`;
	else if (abs < 86_400_000) {
		const hours = Math.floor(abs / 3_600_000);
		const minutes = Math.floor((abs % 3_600_000) / 60_000);
		value = minutes ? `${hours}h ${minutes}m` : `${hours}h`;
	} else {
		const days = Math.floor(abs / 86_400_000);
		value = `${days}d`;
	}
	return future ? `in ${value}` : `${value} ago`;
}

export function formatCountdown(ms: number | null, now: number = Date.now()): string {
	if (ms === null) return '—';
	if (ms <= now) return 'due now';
	return formatRelative(ms, now);
}

export function formatBytes(bytes: number | null | undefined): string {
	if (bytes === null || bytes === undefined) return '—';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) {
		const v = bytes / 1024;
		return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} KiB`;
	}
	const v = bytes / (1024 * 1024);
	return `${v.toFixed(v >= 100 ? 0 : 1)} MiB`;
}

/** Parses "1.5 MiB" style display values back to bytes. */
export function formatDuration(ms: number | null | undefined): string {
	if (ms === null || ms === undefined) return '—';
	if (ms < 1000) return `${Math.round(ms)} ms`;
	return `${(ms / 1000).toFixed(2)} s`;
}

export function formatNumber(n: number): string {
	return new Intl.NumberFormat('en-US').format(n);
}

export function pluralize(count: number, singular: string, plural?: string): string {
	return `${formatNumber(count)} ${count === 1 ? singular : (plural ?? singular + 's')}`;
}

export function formatPercent(ratio: number): string {
	if (!Number.isFinite(ratio)) return '—';
	return `${(ratio * 100).toFixed(1)}%`;
}

export function truncateMiddle(value: string, max = 36): string {
	if (value.length <= max) return value;
	const head = Math.ceil((max - 1) / 2);
	const tail = Math.floor((max - 1) / 2);
	return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function shortId(id: string): string {
	return id.length > 18 ? truncateMiddle(id, 18) : id;
}

export interface ChipMeta {
	label: string;
	tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'accent';
	icon: string;
}

export function deliveryStatusMeta(
	status: DeliveryStatus,
	delivery?: {
		automatic_attempts_used?: number;
		max_attempts?: number;
	}
): ChipMeta {
	switch (status) {
		case 'queued':
			return { label: 'Queued', tone: 'info', icon: 'clock' };
		case 'attempting':
			return { label: 'Attempting', tone: 'info', icon: 'refresh' };
		case 'retrying': {
			const n = delivery?.automatic_attempts_used;
			const max = delivery?.max_attempts;
			return {
				label:
					typeof n === 'number' && typeof max === 'number' ? `Retrying ${n}/${max}` : 'Retrying',
				tone: 'warning',
				icon: 'refresh'
			};
		}
		case 'delivered':
			return { label: 'Delivered', tone: 'success', icon: 'check-circle' };
		case 'dead':
			return { label: 'Dead', tone: 'danger', icon: 'alert' };
	}
}

export function signatureMeta(state: SignatureState): ChipMeta {
	switch (state) {
		case 'verified':
			return { label: 'Verified', tone: 'success', icon: 'shield' };
		case 'invalid':
			return { label: 'Invalid signature', tone: 'danger', icon: 'shield-alert' };
		case 'unverified':
			return { label: 'Unverified', tone: 'neutral', icon: 'shield-off' };
	}
}

const DEAD_REASON_LABELS: Record<string, string> = {
	retries_exhausted: 'Retries exhausted',
	permanent_failure: 'Permanent failure',
	stopped_by_operator: 'Stopped by operator',
	route_deleted: 'Route deleted',
	destination_deleted: 'Destination deleted'
};

const HTTP_STATUS_TEXT: Record<number, string> = {
	200: 'OK',
	201: 'Created',
	202: 'Accepted',
	204: 'No Content',
	301: 'Moved Permanently',
	302: 'Found',
	304: 'Not Modified',
	307: 'Temporary Redirect',
	308: 'Permanent Redirect',
	400: 'Bad Request',
	401: 'Unauthorized',
	403: 'Forbidden',
	404: 'Not Found',
	405: 'Method Not Allowed',
	408: 'Request Timeout',
	409: 'Conflict',
	410: 'Gone',
	413: 'Content Too Large',
	415: 'Unsupported Media Type',
	422: 'Unprocessable Content',
	429: 'Too Many Requests',
	500: 'Internal Server Error',
	502: 'Bad Gateway',
	503: 'Service Unavailable',
	504: 'Gateway Timeout'
};

function humanizeKey(value: string): string {
	const words = value.replace(/[_-]+/g, ' ').trim();
	if (!words) return '';
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Human-readable HTTP status label, e.g. "500 Internal Server Error". */
export function httpStatusLabel(status: number | null | undefined): string | null {
	if (typeof status !== 'number' || !Number.isFinite(status) || status < 100) return null;
	const text = HTTP_STATUS_TEXT[status];
	return text ? `${status} ${text}` : `HTTP ${status}`;
}

/**
 * Human-readable reason for a dead delivery. Keeps API codes (`retries_exhausted`,
 * `stopped_by_operator`, ...) out of the interface while preserving the underlying detail.
 */
export function failureText(
	reason: string | null | undefined,
	lastError?: string | null,
	lastHttpStatus?: number | string | null,
	compact = false
): string {
	const code =
		typeof lastHttpStatus === 'number'
			? lastHttpStatus
			: lastHttpStatus !== null && lastHttpStatus !== undefined && lastHttpStatus !== ''
				? Number(lastHttpStatus)
				: null;
	const validCode = code !== null && Number.isFinite(code) && code >= 100 ? code : null;
	const httpLabel = validCode !== null ? httpStatusLabel(validCode) : null;
	const errorLabel = (() => {
		if (!lastError) return null;
		const trimmed = lastError.trim();
		if (!trimmed) return null;
		const http = /^HTTP\s+(\d{3})$/i.exec(trimmed);
		if (http) return httpStatusLabel(Number(http[1])) ?? `HTTP ${http[1]}`;
		if (trimmed === 'lease_expired') return 'Attempt lease expired';
		if (trimmed === 'delivery_failed') return null;
		return humanizeKey(trimmed);
	})();

	if (!reason) {
		if (compact && validCode !== null) return `HTTP ${validCode}`;
		return httpLabel ?? errorLabel ?? 'Failed permanently';
	}

	const label = DEAD_REASON_LABELS[reason] ?? (humanizeKey(reason) || 'Failed permanently');
	if (reason === 'retries_exhausted' || reason === 'permanent_failure') {
		const detail = compact && validCode !== null ? `HTTP ${validCode}` : (httpLabel ?? errorLabel);
		if (detail && detail.toLowerCase() !== label.toLowerCase()) return `${label} · ${detail}`;
	}
	return label;
}

export function presetLabel(preset: string): string {
	switch (preset) {
		case 'posthook':
			return 'PostHook (HMAC-SHA256)';
		case 'github':
			return 'GitHub';
		case 'stripe':
			return 'Stripe';
		case 'none':
			return 'None';
		default:
			return preset || 'None';
	}
}

export function presetShort(preset: string): string {
	switch (preset) {
		case 'posthook':
			return 'PostHook HMAC-SHA256';
		case 'github':
			return 'GitHub SHA-256';
		case 'stripe':
			return 'Stripe';
		case 'none':
		default:
			return 'No secret set';
	}
}

export function signatureDescription(state: SignatureState, preset: string): string {
	if (preset === 'none') return 'No secret set';
	if (state === 'unverified') return `${presetShort(preset)} · no secret set`;
	return presetShort(preset);
}

export function hostOf(url: string): string {
	try {
		const parsed = new URL(url);
		return parsed.host;
	} catch {
		return url;
	}
}

/** Safe external link target: only http(s) URLs are returned. */
export function safeHttpUrl(url: string): string | null {
	try {
		const parsed = new URL(url);
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
	} catch {
		// fall through
	}
	return null;
}

/** Only same-origin relative paths are valid post-login redirects. */
export function safeNext(next: string | null | undefined): string {
	if (!next) return '/';
	if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
	if (next.includes('\\') || next.includes('\n') || next.includes('\r')) return '/';
	if (next === '/login' || next === '/setup') return '/';
	return next;
}

export function errorTitleFor(status: number): string {
	if (status === 403) return "You don't have access to that.";
	if (status === 404) return 'Not found';
	if (status === 429) return 'Too many requests';
	if (status >= 500) return "The server couldn't load this.";
	return 'Request failed';
}
