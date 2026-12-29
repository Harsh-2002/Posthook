import { describe, expect, it } from 'vitest';
import { buildCurl, shellQuote } from './curl.ts';
import {
	filterSummary,
	normalizeFilter,
	validateBaseUrl,
	validateDestinationUrl,
	validateFilter,
	validateHeaderName,
	validateInt,
	validatePassword,
	validateSlug,
	validateUsername,
	emptyCondition
} from './validation.ts';
import type { Filter } from './types.ts';

describe('account validation', () => {
	it('validates usernames and passwords', () => {
		expect(validateUsername('owner_1')).toBeNull();
		expect(validateUsername('Owner')).not.toBeNull();
		expect(validateUsername('ab')).not.toBeNull();
		expect(validatePassword('short')).not.toBeNull();
		expect(validatePassword('twelve chars')).toBeNull();
	});
});

describe('ingress slug validation', () => {
	it('allows custom lowercase slugs and rejects reserved or malformed values', () => {
		expect(validateSlug('stripe-prod_2')).toBeNull();
		expect(validateSlug('a')).toBeNull();
		expect(validateSlug('')).not.toBeNull();
		expect(validateSlug('UpperCase')).not.toBeNull();
		expect(validateSlug('-leading')).not.toBeNull();
		expect(validateSlug('trailing-')).not.toBeNull();
		expect(validateSlug('has space')).not.toBeNull();
		expect(validateSlug('has/slash')).not.toBeNull();
		expect(validateSlug('api')).not.toBeNull();
		expect(validateSlug('in')).not.toBeNull();
		expect(validateSlug('healthz')).not.toBeNull();
		expect(validateSlug('endpoints')).not.toBeNull();
		expect(validateSlug('audit')).not.toBeNull();
	});
});

describe('url and header validation', () => {
	it('accepts base URLs without path or query', () => {
		expect(validateBaseUrl('https://hooks.example.com')).toBeNull();
		expect(validateBaseUrl('http://localhost:8787')).toBeNull();
		expect(validateBaseUrl('https://hooks.example.com/base')).not.toBeNull();
		expect(validateBaseUrl('https://hooks.example.com?x=1')).not.toBeNull();
		expect(validateBaseUrl('hooks.example.com')).not.toBeNull();
	});

	it('enforces https unless http is allowed', () => {
		expect(validateDestinationUrl('https://api.example.com/hook', false).error).toBeNull();
		expect(validateDestinationUrl('http://10.0.0.5:8080/hook', false).error).not.toBeNull();
		const allowed = validateDestinationUrl('http://10.0.0.5:8080/hook', true);
		expect(allowed.error).toBeNull();
		expect(allowed.warning).not.toBeNull();
		expect(validateDestinationUrl('https://user:pass@example.com', false).error).not.toBeNull();
	});

	it('rejects reserved and malformed header names', () => {
		expect(validateHeaderName('X-Custom-Header')).toBeNull();
		expect(validateHeaderName('X-Posthook-Signature')).not.toBeNull();
		expect(validateHeaderName('Host')).not.toBeNull();
		expect(validateHeaderName('bad header')).not.toBeNull();
	});

	it('validates integers with range messages', () => {
		expect(validateInt('5', 1, 12, 'Max attempts')).toBeNull();
		expect(validateInt('0', 1, 12, 'Max attempts')).toBe('Max attempts must be between 1 and 12.');
		expect(validateInt('2.5', 1, 12, 'Max attempts')).toBe('Max attempts must be a whole number.');
	});
});

describe('filters', () => {
	it('validates condition names and values', () => {
		const filter: Filter = {
			match: 'all',
			conditions: [
				{ field: 'header', op: 'equals', name: '', value: 'push' },
				{ field: 'path', op: 'starts_with', value: '' },
				{ field: 'method', op: 'exists' }
			]
		};
		const errors = validateFilter(filter);
		expect(errors).toHaveLength(2);
		expect(errors[0]).toContain('header name');
		expect(errors[1]).toContain('Condition 2 needs a value');
	});

	it('normalizes conditions for the API', () => {
		const normalized = normalizeFilter({
			match: 'any',
			conditions: [
				{ field: 'body', op: 'equals', name: ' pull_request.action ', value: 'opened' },
				{ field: 'path', op: 'exists', name: 'ignored', value: 'ignored' },
				{ field: 'query', op: 'does_not_exist', name: 'debug' }
			]
		});
		expect(normalized.conditions[0]).toEqual({
			field: 'body',
			op: 'equals',
			name: 'pull_request.action',
			value: 'opened'
		});
		expect(normalized.conditions[1]).toEqual({ field: 'path', op: 'exists' });
		expect(normalized.conditions[2]).toEqual({
			field: 'query',
			op: 'does_not_exist',
			name: 'debug'
		});
	});

	it('summarizes filters', () => {
		expect(filterSummary(null)).toBe('All events');
		expect(filterSummary({ match: 'all', conditions: [] })).toBe('All events');
		const filter: Filter = {
			match: 'all',
			conditions: [
				{ field: 'method', op: 'equals', value: 'POST' },
				{ field: 'header', op: 'equals', name: 'X-GitHub-Event', value: 'push' },
				emptyCondition()
			]
		};
		expect(filterSummary(filter)).toBe(
			'method equals POST and header X-GitHub-Event equals push +1 more'
		);
	});
});

describe('cURL builder', () => {
	it('quotes values for POSIX shells', () => {
		expect(shellQuote("it's")).toBe("'it'\\''s'");
	});

	it('omits secret-bearing headers and builds the direct root ingress URL', () => {
		const curl = buildCurl(
			{
				method: 'POST',
				path: '/demo-abc123/stripe/webhook',
				query: 'source=test',
				headers: [
					['Host', 'hooks.example.com'],
					['Content-Type', 'application/json'],
					['Authorization', 'Bearer secret'],
					['X-Posthook-Signature', 'sha256=abc'],
					['X-Custom', 'kept']
				],
				body_text: '{"hello":"posthook"}'
			},
			'https://hooks.example.com/demo-abc123'
		);
		expect(curl).toContain(
			"curl -X POST 'https://hooks.example.com/demo-abc123/stripe/webhook?source=test'"
		);
		expect(curl).toContain("-H 'X-Custom: kept'");
		expect(curl).not.toContain('Authorization');
		expect(curl).not.toContain('X-Posthook-Signature');
		expect(curl).toContain(`--data-raw '{"hello":"posthook"}'`);
		expect(curl).not.toContain('/in/');
	});

	it('keeps a direct root ingress event path without duplicating the slug', () => {
		const curl = buildCurl(
			{
				method: 'POST',
				path: '/demo-abc123',
				query: '',
				headers: [],
				body_text: '{"ok":true}'
			},
			'https://hooks.example.com/demo-abc123'
		);
		expect(curl).toContain("curl -X POST 'https://hooks.example.com/demo-abc123'");
	});
});
