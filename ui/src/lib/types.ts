// Typed API contract for PostHook v0.1 (see docs/API.md). Field names are snake_case;
// timestamps are Unix milliseconds (UTC).

export type SessionState = 'setup_required' | 'signed_in' | 'signed_out' | 'public';

export interface User {
	id: string;
	username: string;
}

export interface SessionResponse {
	state: SessionState;
	user?: User;
	csrf_token?: string;
}

export interface SetupInput {
	username: string;
	password: string;
}

export interface LoginInput {
	username: string;
	password: string;
}

export interface AuthResponse {
	user: User;
	csrf_token: string;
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
	require_signing_secret: boolean;
	signature_header: string;
	timestamp_header: string;
	signature_tolerance_s: number;
	rotation_grace_minutes: number;
}

export type VerificationPreset = 'posthook' | 'github' | 'stripe' | 'none';

export interface Endpoint {
	id: string;
	name: string;
	slug: string;
	verification_preset: VerificationPreset;
	secret_hint: string | null;
	previous_secret_hint: string | null;
	previous_secret_until_ms: number | null;
	reject_invalid: boolean;
	replay_tolerance_s: number;
	paused: boolean;
	created_at_ms: number;
	updated_at_ms: number;
	ingress_url: string;
	event_count: number;
	route_count: number;
}

export interface EndpointCreateInput {
	name: string;
	slug?: string;
	verification_preset?: VerificationPreset;
	secret?: string;
	reject_invalid?: boolean;
}

export interface EndpointUpdateInput {
	name?: string;
	slug?: string;
	verification_preset?: VerificationPreset;
	reject_invalid?: boolean;
	replay_tolerance_s?: number;
	paused?: boolean;
}

export type HttpMethod = 'POST' | 'PUT' | 'PATCH';
export type SsrfPolicy = 'public' | 'private';

export interface Destination {
	id: string;
	name: string;
	url: string;
	method: HttpMethod;
	signing_secret_hint: string | null;
	previous_signing_secret_hint: string | null;
	previous_signing_secret_until_ms: number | null;
	extra_header_names: string[];
	timeout_ms: number | null;
	ssrf_policy: SsrfPolicy;
	allow_http: boolean;
	paused: boolean;
	breaker_open_until_ms: number | null;
	created_at_ms: number;
	updated_at_ms: number;
}

export interface HeaderPair {
	name: string;
	value: string;
}

export interface DestinationCreateInput {
	name: string;
	url: string;
	method?: HttpMethod;
	signing_secret?: string;
	headers?: HeaderPair[];
	timeout_ms?: number | null;
	ssrf_policy?: SsrfPolicy;
	allow_http?: boolean;
	paused?: boolean;
}

export type DestinationUpdateInput = Partial<Omit<DestinationCreateInput, 'signing_secret'>>;

export interface DestinationTestResult {
	ok: boolean;
	status: number | null;
	duration_ms: number | null;
	error: string | null;
}

export type ConditionField = 'method' | 'path' | 'header' | 'query' | 'body';
export type ConditionOp =
	'equals' | 'does_not_equal' | 'contains' | 'starts_with' | 'exists' | 'does_not_exist';
export type FilterMatch = 'all' | 'any';

export interface FilterCondition {
	field: ConditionField;
	name?: string;
	op: ConditionOp;
	value?: string;
}

export interface Filter {
	match: FilterMatch;
	conditions: FilterCondition[];
}

export type RouteTransform = 'original' | 'envelope';

export interface RouteDestinationRef {
	id: string;
	name: string;
	url: string;
}

export interface Route {
	id: string;
	endpoint_id: string;
	name: string;
	enabled: boolean;
	filter: Filter | null;
	transform: RouteTransform;
	destination_ids: string[];
	destinations: RouteDestinationRef[];
	created_at_ms: number;
	updated_at_ms: number;
}

export interface RouteCreateInput {
	endpoint_id: string;
	name?: string;
	enabled?: boolean;
	filter?: Filter | null;
	transform?: RouteTransform;
	destination_ids: string[];
}

export interface RouteUpdateInput {
	name?: string;
	enabled?: boolean;
	filter?: Filter | null;
	transform?: RouteTransform;
	destination_ids?: string[];
}

export type SignatureState = 'verified' | 'invalid' | 'unverified';

export interface EventSummary {
	id: string;
	endpoint_id: string;
	endpoint_slug: string;
	endpoint_name: string;
	received_at_ms: number;
	method: string;
	path: string;
	query: string;
	content_type: string;
	signature_state: SignatureState;
	signature_preset: string;
	event_type: string;
	external_id: string | null;
	body_size: number;
	duplicate_count: number;
	delivery_count: number;
	delivered_count: number;
	dead_count: number;
}

export interface EventDetail extends EventSummary {
	headers: [string, string][];
	body_text: string | null;
	body_base64: string | null;
	body_encoding: 'utf8' | 'base64';
	idempotency_kind: string;
	idempotency_key: string | null;
	body_sha256: string;
	last_duplicate_at_ms: number | null;
}

export interface EventPage {
	data: EventSummary[];
	next_cursor: string | null;
}

export interface AuditEntry {
	id: number;
	at_ms: number;
	actor_type: string;
	actor_id: string | null;
	action: string;
	resource_type: string | null;
	resource_id: string | null;
	metadata_json: string | null;
}

export interface AuditPage {
	data: AuditEntry[];
	next_cursor: string | null;
}

export interface EventDetailResponse {
	event: EventDetail;
	deliveries: DeliverySummary[];
}

export interface ReplayInput {
	route_ids?: string[];
	allow_active_duplicates?: boolean;
}

export interface ReplayResult {
	created: number;
	skipped: number;
	delivery_ids: string[];
}

export interface BulkReplayResult {
	created: number;
	skipped: number;
	results: { event_id: string; created: number; skipped: number }[];
}

export interface FilterPreview {
	matched: number;
	unmatched: number;
	samples: EventSummary[];
}

export type DeliveryStatus = 'queued' | 'attempting' | 'retrying' | 'delivered' | 'dead';

export interface DeliveryEventRef {
	id: string;
	endpoint_id: string;
	endpoint_slug: string;
	method: string;
	path: string;
	received_at_ms: number;
	signature_state: SignatureState;
}

export interface DeliverySummary {
	id: string;
	event_id: string;
	route_id: string;
	destination_id: string;
	destination_name: string;
	destination_url: string;
	status: DeliveryStatus;
	origin: string;
	attempts_total: number;
	automatic_attempts_used: number;
	max_attempts: number;
	next_attempt_at_ms: number | null;
	last_http_status: number | null;
	last_error: string | null;
	dead_reason: string | null;
	created_at_ms: number;
	updated_at_ms: number;
	event: DeliveryEventRef;
}

export interface Attempt {
	id: string;
	delivery_id: string;
	attempt_no: number;
	manual: boolean;
	state: string;
	started_at_ms: number;
	finished_at_ms: number | null;
	duration_ms: number | null;
	request_headers_json: string;
	request_body_sha256: string;
	request_body_bytes: number;
	http_status: number | null;
	error_code: string | null;
	error_message: string | null;
	response_headers_json: string | null;
	response_body_text: string | null;
	response_body_base64: string | null;
	response_body_bytes: number | null;
	response_truncated: boolean;
}

export interface DeliveryDetailResponse {
	delivery: DeliverySummary;
	attempts: Attempt[];
}

export interface BulkResult {
	updated: number;
	results: { id: string; ok: boolean; error?: string }[];
}

export interface DeleteResult {
	deleted: number;
}

export interface OverviewSignals {
	received_24h: number;
	delivered_24h: number;
	dead_total: number;
	retrying: number;
	queued: number;
	oldest_queued_age_ms: number;
}

export interface BusiestEndpoint {
	id: string;
	name: string;
	slug: string;
	event_count: number;
}

export interface SeriesPoint {
	hour_start_ms: number;
	received: number;
	delivered: number;
	dead: number;
}

export interface Overview {
	signals: OverviewSignals;
	recent_events: EventSummary[];
	needs_attention: DeliverySummary[];
	next_retries: DeliverySummary[];
	busiest_endpoints: BusiestEndpoint[];
	series: SeriesPoint[];
}

export type ApiKeyScope = 'read' | 'replay' | 'manage' | 'keys';
export type ApiKeyPreset = 'read' | 'operator' | 'admin';

export interface ApiKey {
	id: string;
	name: string;
	prefix: string;
	scopes: string[];
	created_at_ms: number;
	last_used_at_ms: number | null;
	expires_at_ms: number | null;
	revoked_at_ms: number | null;
}

export interface ApiKeyCreateInput {
	name: string;
	preset?: ApiKeyPreset;
	scopes?: ApiKeyScope[];
	expires_in_days?: 30 | 90 | 365 | null;
}

export interface ListResponse<T> {
	data: T[];
	next_cursor: string | null;
}

export interface TestEventResult {
	id: string;
}

export type ThemePref = 'system' | 'light' | 'dark';
export type TimestampDisplay = 'local' | 'utc';
