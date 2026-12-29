import type { ConditionField, ConditionOp, Filter, FilterCondition } from './types.ts';

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export function validateUsername(username: string): string | null {
	const value = username.trim();
	if (!value) return 'Enter a username.';
	if (!USERNAME_RE.test(value)) {
		return 'Usernames use 3–32 lowercase letters, numbers, dots, dashes, or underscores.';
	}
	return null;
}

export function validatePassword(password: string): string | null {
	if (password.length < 12) return 'Passwords need at least 12 characters.';
	return null;
}

export const RESERVED_SLUGS = new Set([
	'api',
	'in',
	'healthz',
	'readyz',
	'metrics',
	'login',
	'setup',
	'endpoints',
	'events',
	'destinations',
	'deliveries',
	'dead-letters',
	'api-keys',
	'audit',
	'settings'
]);

export function validateSlug(value: string): string | null {
	const raw = value.trim();
	if (!raw) return 'Enter a slug for the ingress URL.';
	if (raw.length > 64) return 'Slugs can be at most 64 characters.';
	if (!/^[a-z0-9]/.test(raw)) {
		return 'Slug must start with a lowercase letter or number.';
	}
	if (!/^[a-z0-9][a-z0-9_-]*$/.test(raw)) {
		return 'Slug can use lowercase letters, numbers, hyphens, and underscores.';
	}
	if (/[-_]$/.test(raw)) {
		return 'Slug must end with a lowercase letter or number.';
	}
	if (RESERVED_SLUGS.has(raw)) {
		return 'That slug is reserved by PostHook. Choose another.';
	}
	return null;
}

export function validateBaseUrl(value: string): string | null {
	const raw = value.trim();
	if (!raw) return 'Enter the base URL for this instance.';
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return 'Enter a full URL including https://.';
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		return 'Base URL must start with http:// or https://.';
	}
	if (!url.hostname) return 'Enter a host name.';
	if (url.username || url.password) return "Base URL can't include a username or password.";
	if (url.pathname && url.pathname !== '/') return "Base URL can't include a path.";
	if (url.search || url.hash) return "Base URL can't include a query or fragment.";
	return null;
}

export function validateDestinationUrl(
	value: string,
	allowHttp: boolean
): { error: string | null; warning: string | null } {
	const raw = value.trim();
	if (!raw) return { error: 'Enter the destination URL.', warning: null };
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return { error: 'Enter a full URL including https://.', warning: null };
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		return { error: 'Destination URLs must use http:// or https://.', warning: null };
	}
	if (url.username || url.password) {
		return { error: "Destination URLs can't include a username or password.", warning: null };
	}
	if (!url.hostname) return { error: 'Enter a host name.', warning: null };
	if (url.protocol === 'http:' && !allowHttp) {
		return {
			error:
				'Destination URLs must use https://. The owner can allow http for local services in Settings → Delivery & retries.',
			warning: null
		};
	}
	if (url.protocol === 'http:') {
		return {
			error: null,
			warning: 'This URL uses plain http://. Only use it for local services on networks you trust.'
		};
	}
	return { error: null, warning: null };
}

export function validateHeaderName(name: string): string | null {
	const value = name.trim();
	if (!value) return 'Enter a header name.';
	if (!HEADER_NAME_RE.test(value)) return 'Header names can use letters, numbers, and hyphens.';
	if (value.toLowerCase().startsWith('x-posthook-')) {
		return 'X-Posthook-* headers are added by PostHook and cannot be overridden.';
	}
	if (['host', 'content-length', 'transfer-encoding', 'connection'].includes(value.toLowerCase())) {
		return `${value} is set by PostHook and cannot be overridden.`;
	}
	return null;
}

export function validateInt(
	value: number | string,
	min: number,
	max: number,
	label: string
): string | null {
	const n = typeof value === 'string' ? Number(value) : value;
	if (typeof value === 'string' && value.trim() === '') return `Enter a value for ${label}.`;
	if (!Number.isInteger(n)) return `${label} must be a whole number.`;
	if (n < min || n > max) return `${label} must be between ${min} and ${max}.`;
	return null;
}

export const FIELD_LABELS: Record<ConditionField, string> = {
	method: 'Method',
	path: 'Path',
	header: 'Header',
	query: 'Query parameter',
	body: 'JSON body field'
};

export const OP_LABELS: Record<ConditionOp, string> = {
	equals: 'equals',
	does_not_equal: 'does not equal',
	contains: 'contains',
	starts_with: 'starts with',
	exists: 'exists',
	does_not_exist: 'does not exist'
};

export const FIELDS: ConditionField[] = ['method', 'path', 'header', 'query', 'body'];
export const OPS: ConditionOp[] = [
	'equals',
	'does_not_equal',
	'contains',
	'starts_with',
	'exists',
	'does_not_exist'
];

export function needsName(field: ConditionField): boolean {
	return field === 'header' || field === 'query' || field === 'body';
}

export function needsValue(op: ConditionOp): boolean {
	return op !== 'exists' && op !== 'does_not_exist';
}

export function emptyCondition(): FilterCondition {
	return { field: 'method', op: 'equals', value: 'POST' };
}

export function validateFilter(filter: Filter): string[] {
	const errors: string[] = [];
	filter.conditions.forEach((c, i) => {
		const n = i + 1;
		if (needsName(c.field) && !(c.name ?? '').trim()) {
			if (c.field === 'header')
				errors.push(`Condition ${n} needs a header name, like X-GitHub-Event.`);
			else if (c.field === 'query') errors.push(`Condition ${n} needs a query parameter name.`);
			else errors.push(`Condition ${n} needs a JSON body field path, like pull_request.action.`);
		}
		if (needsValue(c.op) && !(c.value ?? '').length) {
			errors.push(`Condition ${n} needs a value.`);
		}
	});
	return errors;
}

/** Clean a condition for the API: rename `name` -> `name`, drop name for method/path, drop value for exists ops. */
export function normalizeFilter(filter: Filter): Filter {
	return {
		match: filter.match,
		conditions: filter.conditions.map((c) => {
			const out: FilterCondition = { field: c.field, op: c.op };
			if (needsName(c.field)) out.name = (c.name ?? '').trim();
			if (needsValue(c.op)) out.value = c.value ?? '';
			return out;
		})
	};
}

export function conditionSummary(c: FilterCondition): string {
	const fieldLabel = FIELD_LABELS[c.field].toLowerCase();
	const subject = needsName(c.field) ? `${fieldLabel} ${c.name || '(missing)'}` : fieldLabel;
	if (!needsValue(c.op)) return `${subject} ${OP_LABELS[c.op]}`;
	return `${subject} ${OP_LABELS[c.op]} ${c.value ?? ''}`;
}

export function filterSummary(filter: Filter | null | undefined): string {
	if (!filter || filter.conditions.length === 0) return 'All events';
	const parts = filter.conditions.slice(0, 2).map(conditionSummary);
	const joiner = filter.match === 'any' ? ' or ' : ' and ';
	const extra = filter.conditions.length > 2 ? ` +${filter.conditions.length - 2} more` : '';
	return `${parts.join(joiner)}${extra}`;
}
