import { describe, expect, it } from 'vitest';
import { datetimeLocalToMs, eventFilterSummary, parseTimeRange, rangeBounds } from './timeRange.ts';

describe('event time ranges', () => {
	it('parses known range values and rejects unknown ones', () => {
		expect(parseTimeRange('24h')).toBe('24h');
		expect(parseTimeRange('custom')).toBe('custom');
		expect(parseTimeRange('')).toBe('');
		expect(parseTimeRange('forever')).toBe('');
		expect(parseTimeRange(null)).toBe('');
	});

	it('resolves preset bounds relative to now', () => {
		const now = 1_800_000_000_000;
		expect(rangeBounds('15m', now)).toEqual({ from_ms: now - 15 * 60_000 });
		expect(rangeBounds('24h', now)).toEqual({ from_ms: now - 24 * 60 * 60_000 });
		expect(rangeBounds('', now)).toEqual({});
		expect(rangeBounds('custom', now)).toEqual({});
	});

	it('parses datetime-local values and ignores invalid input', () => {
		const ms = datetimeLocalToMs('2026-01-02T03:04:05');
		expect(ms).toBe(new Date('2026-01-02T03:04:05').getTime());
		expect(datetimeLocalToMs('')).toBeUndefined();
		expect(datetimeLocalToMs('not-a-date')).toBeUndefined();
	});

	it('summarizes active filters', () => {
		expect(
			eventFilterSummary({ q: 'stripe', eventType: 'invoice.paid', method: 'POST', range: '24h' })
		).toBe('search “stripe”, event type invoice.paid, POST, last 24 hours');
		expect(eventFilterSummary({})).toBe('');
	});
});
