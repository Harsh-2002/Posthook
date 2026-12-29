export type EventTimeRange = '' | '15m' | '1h' | '24h' | '7d' | '30d' | 'custom';

export const EVENT_TIME_RANGES: { value: EventTimeRange; label: string }[] = [
	{ value: '', label: 'Any time' },
	{ value: '15m', label: 'Last 15 minutes' },
	{ value: '1h', label: 'Last hour' },
	{ value: '24h', label: 'Last 24 hours' },
	{ value: '7d', label: 'Last 7 days' },
	{ value: '30d', label: 'Last 30 days' },
	{ value: 'custom', label: 'Custom range' }
];

export function parseTimeRange(value: string | null | undefined): EventTimeRange {
	if (!value) return '';
	return EVENT_TIME_RANGES.some((o) => o.value === value) ? (value as EventTimeRange) : '';
}

const RANGE_MS: Record<Exclude<EventTimeRange, '' | 'custom'>, number> = {
	'15m': 15 * 60_000,
	'1h': 60 * 60_000,
	'24h': 24 * 60 * 60_000,
	'7d': 7 * 24 * 60 * 60_000,
	'30d': 30 * 24 * 60 * 60_000
};

/** Resolve a preset relative to now. Custom ranges are returned separately by the caller. */
export function rangeBounds(
	range: EventTimeRange,
	now = Date.now()
): { from_ms?: number; to_ms?: number } {
	if (range === '' || range === 'custom') return {};
	return { from_ms: now - RANGE_MS[range] };
}

export function datetimeLocalToMs(value: string): number | undefined {
	const trimmed = value.trim();
	if (!trimmed) return undefined;
	const ms = new Date(trimmed).getTime();
	return Number.isFinite(ms) ? ms : undefined;
}

export function eventFilterSummary(opts: {
	q?: string;
	method?: string;
	sig?: string;
	eventType?: string;
	range?: EventTimeRange;
}): string {
	const parts: string[] = [];
	if (opts.q) parts.push(`search “${opts.q}”`);
	if (opts.eventType) parts.push(`event type ${opts.eventType}`);
	if (opts.method) parts.push(opts.method);
	if (opts.sig) parts.push(opts.sig);
	if (opts.range) {
		const label = EVENT_TIME_RANGES.find((o) => o.value === opts.range)?.label ?? opts.range;
		parts.push(label.toLowerCase());
	}
	return parts.join(', ');
}
