import type { EventDetail } from './types.ts';

const OMITTED_HEADERS = new Set([
	'host',
	'content-length',
	'connection',
	'transfer-encoding',
	'accept-encoding',
	'authorization',
	'cookie',
	'proxy-authorization',
	'x-posthook-signature',
	'x-posthook-timestamp'
]);

export function shellQuote(value: string): string {
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Build a copyable cURL command for an event. Secret-bearing headers are omitted. */
export function buildCurl(
	event: Pick<EventDetail, 'method' | 'path' | 'query' | 'headers' | 'body_text'>,
	ingressUrl: string
): string {
	const query = event.query?.startsWith('?') ? event.query : event.query ? `?${event.query}` : '';
	const base = ingressUrl.replace(/\/+$/, '');
	const path = event.path.startsWith('/') ? event.path : `/${event.path}`;
	const url = `${base}${path}${query}`;
	const parts = [`curl -X ${event.method || 'POST'} ${shellQuote(url)}`];
	for (const [name, value] of event.headers ?? []) {
		if (OMITTED_HEADERS.has(name.toLowerCase())) continue;
		parts.push(`-H ${shellQuote(`${name}: ${value}`)}`);
	}
	if (event.body_text) parts.push(`--data-raw ${shellQuote(event.body_text)}`);
	return parts.join(' \\\n  ');
}
