import type {
	ApiKey,
	ApiKeyCreateInput,
	AuthResponse,
	BulkReplayResult,
	BulkResult,
	DeleteResult,
	DeliveryDetailResponse,
	AuditPage,
	DeliverySummary,
	Destination,
	DestinationCreateInput,
	DestinationTestResult,
	DestinationUpdateInput,
	Endpoint,
	EndpointCreateInput,
	EndpointUpdateInput,
	EventDetailResponse,
	EventPage,
	Filter,
	FilterPreview,
	HeaderPair,
	ListResponse,
	LoginInput,
	Overview,
	ReplayInput,
	ReplayResult,
	Route,
	RouteCreateInput,
	RouteUpdateInput,
	SessionResponse,
	Settings,
	SetupInput,
	TestEventResult
} from '../types.ts';

export const API_BASE = '/api/v1';

export class ApiError extends Error {
	readonly code: string;
	readonly status: number;
	readonly requestId?: string;

	constructor(code: string, message: string, status: number, requestId?: string) {
		super(message);
		this.name = 'ApiError';
		this.code = code;
		this.status = status;
		this.requestId = requestId;
	}

	get isNetwork(): boolean {
		return this.status === 0;
	}

	get isUnauthorized(): boolean {
		return this.status === 401;
	}

	get isForbidden(): boolean {
		return this.status === 403;
	}

	get isNotFound(): boolean {
		return this.status === 404;
	}

	get isConflict(): boolean {
		return this.status === 409;
	}
}

const DEFAULT_MESSAGES: Record<number, string> = {
	0: "The server didn't respond. Check your connection and try again.",
	400: 'The server rejected that request. Check the values and try again.',
	401: 'Your session ended. Sign in again to continue.',
	403: "You don't have access to that.",
	404: "That item wasn't found. It may have been deleted.",
	409: 'That change conflicts with the current state. Refresh and try again.',
	413: 'That request is too large.',
	429: 'Too many requests. Wait a moment and try again.',
	500: "The server couldn't complete that request. Try again.",
	502: "The server couldn't complete that request. Try again.",
	503: "The server couldn't complete that request. Try again.",
	504: "The server didn't respond in time. Try again."
};

export function messageForStatus(status: number): string {
	return DEFAULT_MESSAGES[status] ?? DEFAULT_MESSAGES[500];
}

/** Normalize any thrown value into a user-readable ApiError. */
export function toApiError(err: unknown): ApiError {
	if (err instanceof ApiError) return err;
	if (err instanceof DOMException && err.name === 'AbortError') {
		return new ApiError('aborted', 'The request was cancelled.', 0);
	}
	if (err instanceof TypeError) {
		return new ApiError('network', DEFAULT_MESSAGES[0], 0);
	}
	return new ApiError('unknown', 'The request failed. Try again.', 500);
}

/** User-readable message for any error, without raw exceptions or stack traces. */
export function errorMessage(err: unknown, fallback?: string): string {
	if (err instanceof ApiError) {
		if (err.status === 0 || err.code === 'network') {
			return "The server didn't respond. Check your connection and try again.";
		}
		return err.message || messageForStatus(err.status);
	}
	if (err instanceof Error && err.message) return err.message;
	return fallback ?? 'The request failed. Try again.';
}

let csrfToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
let lastRequestId: string | null = null;

export function setCsrfToken(token: string | null): void {
	csrfToken = token;
}

export function getCsrfToken(): string | null {
	return csrfToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
	unauthorizedHandler = handler;
}

export function getLastRequestId(): string | null {
	return lastRequestId;
}

export function buildQuery(
	params: Record<string, string | number | boolean | null | undefined>
): string {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value === undefined || value === null || value === '') continue;
		search.set(key, String(value));
	}
	const out = search.toString();
	return out ? `?${out}` : '';
}

export interface RequestOptions {
	method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
	body?: unknown;
	query?: Record<string, string | number | boolean | null | undefined>;
	signal?: AbortSignal;
	fetch?: typeof fetch;
	/** Auth endpoints handle their own 401s (bad credentials, signed out). */
	skipAuthHandler?: boolean;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
	const method = options.method ?? 'GET';
	const fetcher = options.fetch ?? fetch;
	const url = API_BASE + path + (options.query ? buildQuery(options.query) : '');
	const headers: Record<string, string> = { Accept: 'application/json' };
	const isMutation = method !== 'GET';
	const init: RequestInit = {
		method,
		credentials: 'same-origin',
		headers,
		signal: options.signal
	};
	if (isMutation) {
		headers['Content-Type'] = 'application/json';
		if (csrfToken) headers['X-Posthook-CSRF'] = csrfToken;
		init.body = JSON.stringify(options.body ?? {});
	}

	let response: Response;
	try {
		response = await fetcher(url, init);
	} catch (err) {
		if (err instanceof DOMException && err.name === 'AbortError') throw err;
		throw new ApiError('network', DEFAULT_MESSAGES[0], 0);
	}

	lastRequestId = response.headers.get('X-Request-Id') ?? response.headers.get('Request-Id');

	if (response.status === 204) return undefined as T;

	const contentType = response.headers.get('Content-Type') ?? '';
	const isJson = contentType.includes('json');
	let payload: unknown;
	if (isJson) {
		try {
			payload = await response.json();
		} catch {
			payload = null;
		}
	} else {
		try {
			payload = await response.text();
		} catch {
			payload = null;
		}
	}

	if (!response.ok) {
		const envelope =
			payload && typeof payload === 'object' && 'error' in payload
				? (payload as { error?: { code?: unknown; message?: unknown } }).error
				: undefined;
		const code =
			envelope && typeof envelope.code === 'string' && envelope.code ? envelope.code : 'http_error';
		const rawMessage =
			envelope && typeof envelope.message === 'string' && envelope.message ? envelope.message : '';
		const message = rawMessage || messageForStatus(response.status);
		const error = new ApiError(code, message, response.status, lastRequestId ?? undefined);
		if (response.status === 401 && !options.skipAuthHandler && unauthorizedHandler) {
			unauthorizedHandler();
		}
		throw error;
	}

	return payload as T;
}

function filterPayload(filter: Filter | null | undefined): Filter | null | undefined {
	if (filter === undefined) return undefined;
	if (filter === null) return null;
	return {
		match: filter.match,
		conditions: filter.conditions.map((c) => {
			const out: Filter['conditions'][number] = { field: c.field, op: c.op };
			if (c.field === 'header' || c.field === 'query' || c.field === 'body') {
				out.name = c.name ?? '';
			}
			if (c.op !== 'exists' && c.op !== 'does_not_exist') {
				out.value = c.value ?? '';
			}
			return out;
		})
	};
}

export const api = {
	session: {
		get(options?: RequestOptions) {
			return request<SessionResponse>('/session', { ...options, skipAuthHandler: true });
		},
		setup(input: SetupInput) {
			return request<AuthResponse>('/setup', {
				method: 'POST',
				body: input,
				skipAuthHandler: true
			});
		},
		login(input: LoginInput) {
			return request<AuthResponse>('/session', {
				method: 'POST',
				body: input,
				skipAuthHandler: true
			});
		},
		logout() {
			return request<void>('/session', { method: 'DELETE', skipAuthHandler: true });
		},
		changePassword(currentPassword: string, newPassword: string) {
			return request<{ changed: boolean; revoked_sessions: number }>('/session/password', {
				method: 'POST',
				body: { current_password: currentPassword, new_password: newPassword }
			});
		}
	},
	settings: {
		get(options?: RequestOptions) {
			return request<Settings>('/settings', options);
		},
		update(patch: Partial<Settings>, options?: RequestOptions) {
			return request<Settings>('/settings', { ...options, method: 'PATCH', body: patch });
		}
	},
	endpoints: {
		list(options?: RequestOptions) {
			return request<{ data: Endpoint[] }>('/endpoints', options);
		},
		create(input: EndpointCreateInput, options?: RequestOptions) {
			return request<{ endpoint: Endpoint; secret: string | null }>('/endpoints', {
				...options,
				method: 'POST',
				body: input
			});
		},
		get(id: string, options?: RequestOptions) {
			return request<{ endpoint: Endpoint }>(`/endpoints/${encodeURIComponent(id)}`, options);
		},
		update(id: string, patch: EndpointUpdateInput, options?: RequestOptions) {
			return request<{ endpoint: Endpoint }>(`/endpoints/${encodeURIComponent(id)}`, {
				...options,
				method: 'PATCH',
				body: patch
			});
		},
		remove(id: string) {
			return request<void>(`/endpoints/${encodeURIComponent(id)}`, {
				method: 'DELETE'
			});
		},
		rotateSecret(id: string, secret?: string) {
			return request<{ endpoint: Endpoint; secret: string }>(
				`/endpoints/${encodeURIComponent(id)}/rotate-secret`,
				{ method: 'POST', body: secret ? { secret } : {} }
			);
		},
		rotateUrl(id: string, options?: RequestOptions) {
			return request<{ endpoint: Endpoint }>(`/endpoints/${encodeURIComponent(id)}/rotate-url`, {
				...options,
				method: 'POST',
				body: {}
			});
		},
		testEvent(id: string, body?: unknown) {
			return request<TestEventResult>(`/endpoints/${encodeURIComponent(id)}/test-event`, {
				method: 'POST',
				body: body === undefined ? {} : { body }
			});
		}
	},
	destinations: {
		list(options?: RequestOptions) {
			return request<{ data: Destination[] }>('/destinations', options);
		},
		create(input: DestinationCreateInput) {
			return request<{ destination: Destination; signing_secret: string | null }>('/destinations', {
				method: 'POST',
				body: input
			});
		},
		get(id: string, options?: RequestOptions) {
			return request<{ destination: Destination }>(
				`/destinations/${encodeURIComponent(id)}`,
				options
			);
		},
		update(id: string, patch: DestinationUpdateInput) {
			const body: Record<string, unknown> = { ...patch };
			if ('headers' in body && Array.isArray(body.headers)) {
				body.headers = (body.headers as HeaderPair[]).map((h) => ({
					name: h.name,
					value: h.value
				}));
			}
			return request<{ destination: Destination }>(`/destinations/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body
			});
		},
		remove(id: string) {
			return request<void>(`/destinations/${encodeURIComponent(id)}`, { method: 'DELETE' });
		},
		rotateSecret(id: string, signingSecret?: string) {
			return request<{ destination: Destination; signing_secret: string }>(
				`/destinations/${encodeURIComponent(id)}/rotate-secret`,
				{ method: 'POST', body: signingSecret ? { signing_secret: signingSecret } : {} }
			);
		},
		pause(id: string) {
			return request<{ destination: Destination }>(
				`/destinations/${encodeURIComponent(id)}/pause`,
				{ method: 'POST', body: {} }
			);
		},
		resume(id: string) {
			return request<{ destination: Destination }>(
				`/destinations/${encodeURIComponent(id)}/resume`,
				{ method: 'POST', body: {} }
			);
		},
		test(id: string) {
			return request<DestinationTestResult>(`/destinations/${encodeURIComponent(id)}/test`, {
				method: 'POST',
				body: {}
			});
		}
	},
	routes: {
		list(endpointId?: string, options?: RequestOptions) {
			return request<{ data: Route[] }>('/routes', {
				...options,
				query: endpointId ? { endpoint_id: endpointId } : undefined
			});
		},
		create(input: RouteCreateInput) {
			const body: Record<string, unknown> = { ...input };
			if (input.filter !== undefined) body.filter = filterPayload(input.filter);
			return request<{ route: Route }>('/routes', { method: 'POST', body });
		},
		get(id: string, options?: RequestOptions) {
			return request<{ route: Route }>(`/routes/${encodeURIComponent(id)}`, options);
		},
		update(id: string, patch: RouteUpdateInput, options?: RequestOptions) {
			const body: Record<string, unknown> = { ...patch };
			if ('filter' in patch) body.filter = filterPayload(patch.filter);
			return request<{ route: Route }>(`/routes/${encodeURIComponent(id)}`, {
				...options,
				method: 'PATCH',
				body
			});
		},
		remove(id: string) {
			return request<void>(`/routes/${encodeURIComponent(id)}`, { method: 'DELETE' });
		},
		previewFilter(endpointId: string, filter: Filter | null, limit = 3) {
			return request<FilterPreview>('/filters/preview', {
				method: 'POST',
				body: {
					endpoint_id: endpointId,
					filter: filterPayload(filter) ?? { match: 'all', conditions: [] },
					limit
				}
			});
		}
	},
	events: {
		list(
			params: {
				endpoint_id?: string;
				event_type?: string;
				method?: string;
				signature_state?: string;
				q?: string;
				from_ms?: number;
				to_ms?: number;
				limit?: number;
				cursor?: string | null;
			} = {},
			options?: RequestOptions
		) {
			return request<EventPage>('/events', { ...options, query: params });
		},
		get(id: string, options?: RequestOptions) {
			return request<EventDetailResponse>(`/events/${encodeURIComponent(id)}`, options);
		},
		bodyUrl(id: string) {
			return `${API_BASE}/events/${encodeURIComponent(id)}/body`;
		},
		replay(id: string, input: ReplayInput = {}) {
			return request<ReplayResult>(`/events/${encodeURIComponent(id)}/replay`, {
				method: 'POST',
				body: input
			});
		},
		bulkReplay(eventIds: string[], allowActiveDuplicates = false) {
			return request<BulkReplayResult>('/events/replay', {
				method: 'POST',
				body: { event_ids: eventIds, allow_active_duplicates: allowActiveDuplicates }
			});
		}
	},
	deliveries: {
		list(
			params: {
				status?: string;
				endpoint_id?: string;
				destination_id?: string;
				event_id?: string;
				limit?: number;
				cursor?: string | null;
			} = {},
			options?: RequestOptions
		) {
			return request<ListResponse<DeliverySummary>>('/deliveries', { ...options, query: params });
		},
		get(id: string, options?: RequestOptions) {
			return request<DeliveryDetailResponse>(`/deliveries/${encodeURIComponent(id)}`, options);
		},
		retry(id: string) {
			return request<{ delivery: DeliverySummary }>(`/deliveries/${encodeURIComponent(id)}/retry`, {
				method: 'POST',
				body: {}
			});
		},
		stop(id: string) {
			return request<{ delivery: DeliverySummary }>(`/deliveries/${encodeURIComponent(id)}/stop`, {
				method: 'POST',
				body: {}
			});
		},
		bulkRetry(deliveryIds: string[]) {
			return request<BulkResult>('/deliveries/retry', {
				method: 'POST',
				body: { delivery_ids: deliveryIds }
			});
		},
		bulkStop(deliveryIds: string[]) {
			return request<BulkResult>('/deliveries/stop', {
				method: 'POST',
				body: { delivery_ids: deliveryIds }
			});
		}
	},
	deadLetters: {
		retry(deliveryIds: string[]) {
			return request<BulkResult>('/dead-letters/retry', {
				method: 'POST',
				body: { delivery_ids: deliveryIds }
			});
		},
		remove(deliveryIds: string[]) {
			return request<DeleteResult>('/dead-letters/delete', {
				method: 'POST',
				body: { delivery_ids: deliveryIds }
			});
		}
	},
	overview: {
		get(options?: RequestOptions) {
			return request<Overview>('/overview', options);
		}
	},
	audit: {
		list(
			params: {
				action?: string;
				actor_type?: string;
				resource_type?: string;
				resource_id?: string;
				from_ms?: number;
				to_ms?: number;
				limit?: number;
				cursor?: string | null;
			} = {},
			options?: RequestOptions
		) {
			return request<AuditPage>('/audit', { ...options, query: params });
		}
	},
	apiKeys: {
		list(options?: RequestOptions) {
			return request<{ data: ApiKey[] }>('/api-keys', options);
		},
		create(input: ApiKeyCreateInput) {
			return request<{ api_key: ApiKey; token: string }>('/api-keys', {
				method: 'POST',
				body: input
			});
		},
		revoke(id: string) {
			return request<{ api_key: ApiKey }>(`/api-keys/${encodeURIComponent(id)}/revoke`, {
				method: 'POST',
				body: {}
			});
		}
	}
};
