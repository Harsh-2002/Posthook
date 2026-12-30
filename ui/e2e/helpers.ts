import { createHmac } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { api } from './fixtures';

export interface EndpointSummary {
	id: string;
	name: string;
	slug: string;
	ingress_url: string;
	verification_preset: string;
	event_count: number;
	route_count: number;
}

export interface EndpointCreated {
	endpoint: EndpointSummary;
	secret: string | null;
}

export interface DestinationSummary {
	id: string;
	name: string;
	url: string;
	method: string;
	allow_http: boolean;
	ssrf_policy: string;
	extra_header_names: string[];
	paused: boolean;
}

export interface DestinationCreated {
	destination: DestinationSummary;
	signing_secret: string | null;
}

export interface RouteSummary {
	id: string;
	name: string;
	enabled: boolean;
	transform: string;
	filter: unknown;
	destination_ids: string[];
}

export interface EventSummary {
	id: string;
	endpoint_id: string;
	method: string;
	path: string;
	query: string;
	event_type: string;
	external_id: string | null;
	signature_state: string;
	delivery_count: number;
	dead_count: number;
	delivered_count: number;
}

export interface DeliverySummary {
	id: string;
	event_id: string;
	status: string;
	destination_name: string;
	attempts_total: number;
	automatic_attempts_used: number;
	max_attempts: number;
	last_http_status: number | null;
	dead_reason: string | null;
}

export interface Settings {
	base_url: string;
	event_retention_days: number;
	dead_letter_retention_days: number;
	max_payload_bytes: number;
	ingress_rate_limit_rpm: number;
	request_timeout_ms: number;
	max_attempts: number;
	base_delay_ms: number;
	max_delay_ms: number;
	honor_retry_after: boolean;
	concurrent_deliveries: number;
	allow_http_destinations: boolean;
	signature_header: string;
	timestamp_header: string;
	signature_tolerance_s: number;
	rotation_grace_minutes: number;
	require_signing_secret: boolean;
}

export async function createEndpoint(
	baseURL: string,
	input: {
		name: string;
		slug?: string;
		verification_preset?: 'none' | 'posthook' | 'github' | 'stripe';
		reject_invalid?: boolean;
	} = { name: 'Test endpoint', verification_preset: 'none' }
): Promise<EndpointCreated> {
	return api<EndpointCreated>(baseURL, 'POST', '/api/v1/endpoints', input);
}

export async function getSettings(baseURL: string): Promise<Settings> {
	return api<Settings>(baseURL, 'GET', '/api/v1/settings');
}

export async function patchSettings(baseURL: string, patch: Partial<Settings>): Promise<Settings> {
	return api<Settings>(baseURL, 'PATCH', '/api/v1/settings', patch);
}

export async function createHttpDestination(
	baseURL: string,
	input: { name: string; url: string; allow_http?: boolean; ssrf_policy?: string }
): Promise<DestinationCreated> {
	await patchSettings(baseURL, { allow_http_destinations: true });
	return api<DestinationCreated>(baseURL, 'POST', '/api/v1/destinations', {
		name: input.name,
		url: input.url,
		method: 'POST',
		ssrf_policy: input.ssrf_policy ?? 'private',
		allow_http: input.allow_http ?? true
	});
}

export async function createRoute(
	baseURL: string,
	input: {
		endpoint_id: string;
		name: string;
		destination_ids: string[];
		enabled?: boolean;
		filter?: unknown;
		transform?: 'original' | 'envelope';
	}
): Promise<RouteSummary> {
	const body = await api<{ route: RouteSummary }>(baseURL, 'POST', '/api/v1/routes', {
		endpoint_id: input.endpoint_id,
		name: input.name,
		enabled: input.enabled ?? true,
		destination_ids: input.destination_ids,
		...(input.filter ? { filter: input.filter } : {}),
		...(input.transform ? { transform: input.transform } : {})
	});
	return body.route;
}

export interface IngestOptions {
	method?: string;
	headers?: Record<string, string>;
	body?: string;
}

export async function ingest(
	baseURL: string,
	slug: string,
	pathSuffix = '',
	options: IngestOptions = {}
): Promise<Response> {
	const headers: Record<string, string> = { ...(options.headers ?? {}) };
	if (
		options.body !== undefined &&
		!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')
	) {
		headers['content-type'] = 'application/json';
	}
	return fetch(`${baseURL}/${slug}${pathSuffix}`, {
		method: options.method ?? 'POST',
		headers,
		body: options.body
	});
}

export function githubSignature(secret: string, body: string): string {
	return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

export async function listEvents(baseURL: string, endpointId: string): Promise<EventSummary[]> {
	const res = await api<{ data: EventSummary[] }>(
		baseURL,
		'GET',
		`/api/v1/events?endpoint_id=${encodeURIComponent(endpointId)}&limit=50`
	);
	return res.data;
}

export async function waitForEventCount(
	baseURL: string,
	endpointId: string,
	count: number
): Promise<EventSummary[]> {
	let events: EventSummary[] = [];
	await expect
		.poll(
			async () => {
				events = await listEvents(baseURL, endpointId);
				return events.length;
			},
			{ timeout: 8_000 }
		)
		.toBe(count);
	return events;
}

export async function listDeliveries(
	baseURL: string,
	query: Record<string, string> = {}
): Promise<DeliverySummary[]> {
	const params = new URLSearchParams(query);
	const res = await api<{ data: DeliverySummary[] }>(
		baseURL,
		'GET',
		`/api/v1/deliveries${params.size ? `?${params}` : ''}`
	);
	return res.data;
}

export async function noHorizontalOverflow(page: Page, label?: string): Promise<void> {
	await page.evaluate(async () => {
		await document.fonts.ready;
	});
	const metrics = await page.evaluate(() => {
		const root = document.documentElement;
		const body = document.body;
		return {
			innerWidth: window.innerWidth,
			rootScrollWidth: root.scrollWidth,
			rootClientWidth: root.clientWidth,
			bodyScrollWidth: body.scrollWidth,
			bodyClientWidth: body.clientWidth
		};
	});
	expect(
		metrics.rootScrollWidth,
		`${label ?? 'page'} overflows horizontally: ${JSON.stringify(metrics)}`
	).toBeLessThanOrEqual(metrics.rootClientWidth + 1);
	expect(
		metrics.bodyScrollWidth,
		`${label ?? 'page'} body overflows horizontally: ${JSON.stringify(metrics)}`
	).toBeLessThanOrEqual(metrics.bodyClientWidth + 1);
}

export function localInputValue(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

export interface RichSeed {
	endpointId: string;
	eventIds: string[];
	deliveries: DeliverySummary[];
	okDestination: DestinationSummary;
	failDestination: DestinationSummary;
}

/** Seed a public-mode instance with endpoints, signed events, route fan-out, deliveries, and dead letters. */
export async function seedRichData(
	baseURL: string,
	receiver: { url: (pathname: string) => string },
	prefix = 'demo'
): Promise<RichSeed> {
	await patchSettings(baseURL, {
		allow_http_destinations: true,
		max_attempts: 2,
		base_delay_ms: 1000,
		max_delay_ms: 30_000,
		request_timeout_ms: 5000,
		honor_retry_after: false
	});
	const created = await createEndpoint(baseURL, {
		name: 'Demo endpoint',
		slug: `${prefix}-hook`,
		verification_preset: 'github',
		reject_invalid: false
	});
	const secret = created.secret ?? '';
	const okDestination = (
		await createHttpDestination(baseURL, {
			name: 'Receiver ok',
			url: receiver.url('/ok')
		})
	).destination;
	const failDestination = (
		await createHttpDestination(baseURL, {
			name: 'Receiver failing',
			url: receiver.url('/fail')
		})
	).destination;
	await createRoute(baseURL, {
		endpoint_id: created.endpoint.id,
		name: 'Deliver to both receivers',
		destination_ids: [okDestination.id, failDestination.id]
	});

	const bodies = [
		JSON.stringify({ order_id: 'demo-order-1', total: 42, event: 'invoice.paid' }),
		JSON.stringify({ order_id: 'demo-order-2', total: 84, event: 'invoice.paid' })
	];
	for (const [index, body] of bodies.entries()) {
		const res = await fetch(
			`${baseURL}/${created.endpoint.slug}/orders?source=demo&item=${index + 1}`,
			{
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'x-github-event': 'invoice.paid',
					'x-github-delivery': `delivery-${prefix}-${index + 1}`,
					'x-hub-signature-256': githubSignature(secret, body)
				},
				body
			}
		);
		expect(res.status, 'seed ingress status').toBe(202);
	}
	const events = await waitForEventCount(baseURL, created.endpoint.id, bodies.length);
	let deliveries: DeliverySummary[] = [];
	await expect
		.poll(
			async () => {
				deliveries = await listDeliveries(baseURL, { endpoint_id: created.endpoint.id });
				return deliveries.map((delivery) => delivery.status).sort();
			},
			{ timeout: 15_000 }
		)
		.toEqual(['dead', 'dead', 'delivered', 'delivered']);

	return {
		endpointId: created.endpoint.id,
		eventIds: events.map((event) => event.id),
		deliveries,
		okDestination,
		failDestination
	};
}
