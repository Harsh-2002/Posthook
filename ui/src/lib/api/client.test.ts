import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	api,
	ApiError,
	buildQuery,
	errorMessage,
	getCsrfToken,
	request,
	setCsrfToken,
	setUnauthorizedHandler,
	toApiError
} from './client.ts';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers }
	});
}

describe('buildQuery', () => {
	it('drops empty values and encodes the rest', () => {
		expect(buildQuery({ a: 1, b: '', c: undefined, d: null, e: false, q: 'a b' })).toBe(
			'?a=1&e=false&q=a+b'
		);
		expect(buildQuery({})).toBe('');
	});
});

describe('request wrapper', () => {
	beforeEach(() => {
		setCsrfToken(null);
		setUnauthorizedHandler(null);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		setUnauthorizedHandler(null);
		setCsrfToken(null);
	});

	it('adds CSRF and JSON headers on mutations only', async () => {
		setCsrfToken('csrf-123');
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ endpoint: { id: 'ep_1' } }));
		await api.endpoints.update('ep_1', { paused: true }, { fetch: fetchMock });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/endpoints/ep_1');
		expect(init?.method).toBe('PATCH');
		expect(init?.credentials).toBe('same-origin');
		expect(init?.body).toBe(JSON.stringify({ paused: true }));
		const headers = init?.headers as Record<string, string>;
		expect(headers['X-Posthook-CSRF']).toBe('csrf-123');
		expect(headers['Content-Type']).toBe('application/json');
	});

	it('does not add CSRF on GET and builds query strings', async () => {
		setCsrfToken('csrf-123');
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ data: [], next_cursor: null }));
		await api.events.list(
			{ endpoint_id: 'ep_1', method: 'POST', q: '', limit: 50 },
			{ fetch: fetchMock }
		);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/events?endpoint_id=ep_1&method=POST&limit=50');
		const headers = init?.headers as Record<string, string>;
		expect(headers['X-Posthook-CSRF']).toBeUndefined();
		expect(init?.body).toBeUndefined();
	});

	it('passes event type and time bounds when listing events', async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ data: [], next_cursor: null }));
		await api.events.list(
			{
				endpoint_id: 'ep_1',
				event_type: 'invoice.paid',
				from_ms: 1000,
				to_ms: 2000,
				q: 'invoice',
				limit: 25
			},
			{ fetch: fetchMock }
		);
		const [url] = fetchMock.mock.calls[0];
		expect(url).toBe(
			'/api/v1/events?endpoint_id=ep_1&event_type=invoice.paid&from_ms=1000&to_ms=2000&q=invoice&limit=25'
		);
	});

	it('rotates an endpoint ingress URL with a POST', async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ endpoint: { id: 'ep_1', slug: 'new-slug' } }));
		await api.endpoints.rotateUrl('ep_1', { fetch: fetchMock });
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/endpoints/ep_1/rotate-url');
		expect(init?.method).toBe('POST');
		expect(init?.body).toBe('{}');
	});

	it('lists audit entries with filters and no CSRF header', async () => {
		setCsrfToken('csrf-123');
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ data: [], next_cursor: null }));
		await api.audit.list(
			{ action: 'endpoint.rotate_url', actor_type: 'owner', limit: 50 },
			{ fetch: fetchMock }
		);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/audit?action=endpoint.rotate_url&actor_type=owner&limit=50');
		expect((init?.headers as Record<string, string>)['X-Posthook-CSRF']).toBeUndefined();
	});

	it('creates an endpoint with a custom slug and updates it later', async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ endpoint: { id: 'ep_1', slug: 'custom-hook' } }));
		await api.endpoints.create(
			{ name: 'Custom endpoint', slug: 'custom-hook', verification_preset: 'none' },
			{ fetch: fetchMock }
		);
		expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/endpoints');
		expect(fetchMock.mock.calls[0][1]?.body).toBe(
			JSON.stringify({ name: 'Custom endpoint', slug: 'custom-hook', verification_preset: 'none' })
		);
		const updateMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ endpoint: { id: 'ep_1', slug: 'renamed-hook' } }));
		await api.endpoints.update('ep_1', { slug: 'renamed-hook' }, { fetch: updateMock });
		expect(updateMock.mock.calls[0][0]).toBe('/api/v1/endpoints/ep_1');
		expect(updateMock.mock.calls[0][1]?.method).toBe('PATCH');
		expect(updateMock.mock.calls[0][1]?.body).toBe(JSON.stringify({ slug: 'renamed-hook' }));
	});

	it('posts a password change', async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ changed: true, revoked_sessions: 2 }));
		vi.stubGlobal('fetch', fetchMock);
		await api.session.changePassword('current-password', 'new-password-123');
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/session/password');
		expect(init?.method).toBe('POST');
		expect(init?.body).toBe(
			JSON.stringify({ current_password: 'current-password', new_password: 'new-password-123' })
		);
	});

	it('deletes an endpoint by id', async () => {
		const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
		vi.stubGlobal('fetch', fetchMock);
		await api.endpoints.remove('ep_1');
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/endpoints/ep_1');
		expect(init?.method).toBe('DELETE');
		expect(init?.body).toBe('{}');
	});

	it('normalizes filters on route updates and keeps null filters', async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(jsonResponse({ route: { id: 'rt_1' } }));
		await api.routes.update(
			'rt_1',
			{
				filter: {
					match: 'all',
					conditions: [
						{ field: 'header', op: 'equals', name: 'X-Event', value: 'push' },
						{ field: 'path', op: 'exists' }
					]
				}
			},
			{ fetch: fetchMock }
		);
		const [, init] = fetchMock.mock.calls[0];
		expect(JSON.parse(init?.body as string)).toEqual({
			filter: {
				match: 'all',
				conditions: [
					{ field: 'header', op: 'equals', name: 'X-Event', value: 'push' },
					{ field: 'path', op: 'exists' }
				]
			}
		});

		const f2 = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ route: { id: 'rt_1' } }));
		await api.routes.update('rt_1', { filter: null }, { fetch: f2 });
		expect(f2.mock.calls[0][1]?.body).toBe(JSON.stringify({ filter: null }));
	});

	it('rejects with ApiError details and calls the unauthorized handler on 401', async () => {
		const onUnauthorized = vi.fn();
		setUnauthorizedHandler(onUnauthorized);
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(
				jsonResponse({ error: { code: 'session_expired', message: 'Your session ended.' } }, 401)
			);
		await expect(api.endpoints.list({ fetch: fetchMock })).rejects.toMatchObject({
			code: 'session_expired',
			message: 'Your session ended.',
			status: 401
		});
		expect(onUnauthorized).toHaveBeenCalledTimes(1);
	});

	it('does not fire the unauthorized handler for auth endpoints', async () => {
		const onUnauthorized = vi.fn();
		setUnauthorizedHandler(onUnauthorized);
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(
				jsonResponse({ error: { code: 'invalid_credentials', message: 'Bad login' } }, 401)
			);
		vi.stubGlobal('fetch', fetchMock);
		await expect(
			api.session.login({ username: 'owner', password: 'wrong' })
		).rejects.toBeInstanceOf(ApiError);
		expect(onUnauthorized).not.toHaveBeenCalled();
	});

	it('normalizes network failures into ApiError', async () => {
		const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
		const err = await request('/overview', { fetch: fetchMock }).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ApiError);
		expect((err as ApiError).status).toBe(0);
		expect((err as ApiError).code).toBe('network');
		expect(errorMessage(err)).toContain("The server didn't respond");
		expect(toApiError(new Error('x'))).toBeInstanceOf(ApiError);
	});

	it('returns undefined for 204 responses', async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(new Response(null, { status: 204, headers: { 'X-Request-Id': 'req_1' } }));
		vi.stubGlobal('fetch', fetchMock);
		await expect(api.session.logout()).resolves.toBeUndefined();
	});

	it('falls back to a status message when the error body is not JSON', async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValue(new Response('<html>bad gateway</html>', { status: 502 }));
		await expect(api.overview.get({ fetch: fetchMock })).rejects.toMatchObject({
			status: 502,
			message: "The server couldn't complete that request. Try again."
		});
	});

	it('stores and clears the CSRF token in memory', () => {
		setCsrfToken('abc');
		expect(getCsrfToken()).toBe('abc');
		setCsrfToken(null);
		expect(getCsrfToken()).toBeNull();
	});
});
