import { describe, expect, it } from 'vitest';
import {
	formatAbsolute,
	formatBytes,
	formatClock,
	formatDuration,
	formatNumber,
	formatRelative,
	failureText,
	hostOf,
	httpStatusLabel,
	pluralize,
	presetLabel,
	safeHttpUrl,
	safeNext,
	signatureMeta,
	deliveryStatusMeta
} from './format.ts';

describe('format time', () => {
	const t = Date.UTC(2026, 11, 28, 14, 32, 10, 482);

	it('formats UTC timestamps with optional zone and milliseconds', () => {
		expect(formatAbsolute(t, 'utc')).toBe('2026-12-28 14:32:10');
		expect(formatAbsolute(t, 'utc', { millis: true })).toBe('2026-12-28 14:32:10.482');
		expect(formatAbsolute(t, 'utc', { zone: true })).toBe('2026-12-28 14:32:10 UTC');
		expect(formatClock(t, 'utc')).toBe('14:32:10');
	});

	it('formats relative times in both directions', () => {
		const now = t;
		expect(formatRelative(t - 12_000, now)).toBe('12s ago');
		expect(formatRelative(t - 3 * 60_000, now)).toBe('3m ago');
		expect(formatRelative(t + 42_000, now)).toBe('in 42s');
		expect(formatRelative(t + 65 * 60_000, now)).toBe('in 1h 5m');
		expect(formatRelative(t - 3000, now)).toBe('just now');
	});
});

describe('format numbers and sizes', () => {
	it('formats bytes', () => {
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(512)).toBe('512 B');
		expect(formatBytes(1024)).toBe('1.0 KiB');
		expect(formatBytes(128 * 1024)).toBe('128 KiB');
		expect(formatBytes(1024 * 1024)).toBe('1.0 MiB');
	});

	it('formats durations and counts', () => {
		expect(formatDuration(184)).toBe('184 ms');
		expect(formatDuration(1240)).toBe('1.24 s');
		expect(formatDuration(null)).toBe('—');
		expect(formatNumber(12480)).toBe('12,480');
		expect(pluralize(1, 'route')).toBe('1 route');
		expect(pluralize(3, 'delivery', 'deliveries')).toBe('3 deliveries');
	});
});

describe('safeNext', () => {
	it('accepts relative same-origin paths', () => {
		expect(safeNext('/endpoints/abc?tab=routes')).toBe('/endpoints/abc?tab=routes');
		expect(safeNext('/')).toBe('/');
	});

	it('rejects open redirects and auth pages', () => {
		expect(safeNext('//evil.example')).toBe('/');
		expect(safeNext('https://evil.example')).toBe('/');
		expect(safeNext('/\\evil')).toBe('/');
		expect(safeNext('/login')).toBe('/');
		expect(safeNext('/setup')).toBe('/');
		expect(safeNext(null)).toBe('/');
	});
});

describe('status and url helpers', () => {
	it('maps delivery states to label, tone, and icon', () => {
		expect(deliveryStatusMeta('delivered')).toMatchObject({ label: 'Delivered', tone: 'success' });
		expect(
			deliveryStatusMeta('retrying', { automatic_attempts_used: 2, max_attempts: 5 })
		).toMatchObject({
			label: 'Retrying 2/5',
			tone: 'warning'
		});
		expect(deliveryStatusMeta('dead').tone).toBe('danger');
	});

	it('maps signature states', () => {
		expect(signatureMeta('invalid')).toMatchObject({ label: 'Invalid signature', tone: 'danger' });
		expect(signatureMeta('unverified').tone).toBe('neutral');
	});

	it('allows only http(s) URLs for links', () => {
		expect(safeHttpUrl('https://example.com/hook')).toBe('https://example.com/hook');
		expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
		expect(safeHttpUrl('data:text/html,hi')).toBeNull();
	});

	it('extracts hosts and labels presets', () => {
		expect(hostOf('https://api.example.com:8443/hooks')).toBe('api.example.com:8443');
		expect(hostOf('not a url')).toBe('not a url');
		expect(presetLabel('posthook')).toBe('PostHook (HMAC-SHA256)');
		expect(presetLabel('none')).toBe('None');
	});

	it('turns delivery failure codes into plain copy', () => {
		expect(httpStatusLabel(500)).toBe('500 Internal Server Error');
		expect(httpStatusLabel(429)).toBe('429 Too Many Requests');
		expect(httpStatusLabel(599)).toBe('HTTP 599');
		expect(httpStatusLabel(null)).toBeNull();
		expect(failureText('retries_exhausted', 'HTTP 500', 500)).toBe(
			'Retries exhausted · 500 Internal Server Error'
		);
		expect(failureText('permanent_failure', null, 404)).toBe('Permanent failure · 404 Not Found');
		expect(failureText('stopped_by_operator', 'HTTP 503', 503)).toBe('Stopped by operator');
		expect(failureText('route_deleted')).toBe('Route deleted');
		expect(failureText('destination_deleted')).toBe('Destination deleted');
		expect(failureText(null, 'HTTP 502', 502)).toBe('502 Bad Gateway');
		expect(failureText(null, 'lease_expired')).toBe('Attempt lease expired');
		expect(failureText('custom_reason')).toBe('Custom reason');
		expect(failureText('retries_exhausted', 'HTTP 500', 500, true)).toBe(
			'Retries exhausted · HTTP 500'
		);
		expect(failureText(null, 'HTTP 502', 502, true)).toBe('HTTP 502');
		expect(failureText(null, null, null)).toBe('Failed permanently');
	});
});
