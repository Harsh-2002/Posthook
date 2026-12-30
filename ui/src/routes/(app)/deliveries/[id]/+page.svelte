<script lang="ts">
	import { page } from '$app/state';
	import { api, ApiError, errorMessage } from '#lib/api/client.ts';
	import { downloadJson } from '#lib/download.ts';
	import { failureText, formatBytes, formatDuration, hostOf, pluralize } from '#lib/format.ts';
	import { parseHeadersJson } from '#lib/json.ts';
	import { watchStream, type StreamEvent } from '#lib/stores/stream.svelte.ts';
	import type { Attempt, DeliveryDetailResponse } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import JsonViewer from '#lib/components/JsonViewer.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';

	let id = $derived(page.params.id ?? '');
	let data = $state.raw<DeliveryDetailResponse | null>(null);
	let loading = $state(true);
	let error = $state<ApiError | string | null>(null);
	let notFound = $state(false);
	let loadedId: string | null = null;
	let reloadTick = $state(0);
	let mounted = true;

	let selectedAttemptId = $state<string | null>(null);
	let lastAttemptCount = 0;
	let lastAttemptNo: number | null = null;

	let actionBusy = $state<'retry' | 'stop' | null>(null);
	let actionError = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);

	let sendAgainOpen = $state(false);
	let stopOpen = $state(false);

	let delivery = $derived(data?.delivery ?? null);
	let attempts = $derived(
		data ? [...data.attempts].sort((a, b) => a.attempt_no - b.attempt_no) : []
	);
	let selectedAttempt = $derived(attempts.find((a) => a.id === selectedAttemptId) ?? null);
	let scheduledAttemptNo = $derived(attempts.length + 1);
	let scheduledLabel = $derived.by(() => {
		if (!delivery) return '';
		if (delivery.status === 'queued' && attempts.length === 0) return 'First attempt queued';
		return `Attempt ${Math.max(scheduledAttemptNo, delivery.attempts_total + 1)} scheduled`;
	});

	function applyData(next: DeliveryDetailResponse, autoSelect: boolean) {
		data = next;
		const sorted = [...next.attempts].sort((a, b) => a.attempt_no - b.attempt_no);
		const latest = sorted[sorted.length - 1] ?? null;
		if (autoSelect || !selectedAttemptId || !sorted.some((a) => a.id === selectedAttemptId)) {
			selectedAttemptId = latest?.id ?? null;
		} else if (sorted.length > lastAttemptCount && latest && latest.id !== selectedAttemptId) {
			// A new attempt arrived while reading: select it and announce.
			if (lastAttemptNo !== null && latest.attempt_no > lastAttemptNo) {
				selectedAttemptId = latest.id;
				statusMessage = `Attempt ${latest.attempt_no} finished: ${attemptOutcome(latest)}.`;
			}
		}
		lastAttemptCount = sorted.length;
		lastAttemptNo = latest?.attempt_no ?? null;
	}

	async function load(first: boolean) {
		const myId = id;
		if (first) {
			loading = true;
			error = null;
			notFound = false;
		}
		try {
			const res = await api.deliveries.get(myId);
			if (!mounted || myId !== id) return;
			applyData(res, first);
			error = null;
			loadedId = myId;
		} catch (err) {
			if (!mounted || myId !== id) return;
			const apiErr =
				err instanceof ApiError ? err : new ApiError('unknown', errorMessage(err), 500);
			if (apiErr.status === 404) notFound = true;
			else error = apiErr;
		} finally {
			if (mounted && myId === id) loading = false;
		}
	}

	$effect(() => {
		mounted = true;
		const myId = id;
		const tick = reloadTick;
		void myId;
		void tick;
		const first = loadedId !== myId;
		if (first) {
			data = null;
			selectedAttemptId = null;
			lastAttemptCount = 0;
			lastAttemptNo = null;
			actionError = null;
			statusMessage = null;
		}
		void load(first);
		return () => {
			mounted = false;
		};
	});

	$effect(() => {
		const myId = id;
		async function onStream(evt: StreamEvent) {
			if (evt.type === 'delivery.updated') {
				const update = evt.data as { id?: string } | null;
				if (update?.id && update.id !== myId) return;
			}
			try {
				const res = await api.deliveries.get(myId);
				if (myId !== id || !mounted) return;
				if (data) applyData(res, false);
				else {
					applyData(res, true);
					loading = false;
					loadedId = myId;
				}
			} catch {
				// Keep the current view; reconnect resync retries.
			}
		}
		const stop = watchStream(
			['delivery.updated'],
			(evt: StreamEvent) => {
				void onStream(evt);
			},
			100
		);
		return stop;
	});

	$effect(() => {
		if (delivery) setTitle(`${delivery.destination_name} · Delivery`);
	});

	const STATUS_TEXT: Record<number, string> = {
		200: 'OK',
		201: 'Created',
		202: 'Accepted',
		204: 'No Content',
		301: 'Moved Permanently',
		302: 'Found',
		307: 'Temporary Redirect',
		308: 'Permanent Redirect',
		400: 'Bad Request',
		401: 'Unauthorized',
		403: 'Forbidden',
		404: 'Not Found',
		405: 'Method Not Allowed',
		408: 'Request Timeout',
		409: 'Conflict',
		410: 'Gone',
		413: 'Content Too Large',
		415: 'Unsupported Media Type',
		422: 'Unprocessable Content',
		429: 'Too Many Requests',
		500: 'Internal Server Error',
		502: 'Bad Gateway',
		503: 'Service Unavailable',
		504: 'Gateway Timeout'
	};

	function statusLine(status: number | null): string {
		if (status === null) return 'No HTTP response';
		const text = STATUS_TEXT[status];
		return text ? `${status} ${text}` : `HTTP ${status}`;
	}

	function attemptOutcome(attempt: Attempt): string {
		if (attempt.http_status !== null) return statusLine(attempt.http_status);
		if (attempt.error_message) return attempt.error_message;
		if (attempt.error_code) return attempt.error_code.replaceAll('_', ' ');
		if (attempt.finished_at_ms === null) return 'In progress';
		return 'No response';
	}

	function isSuccess(status: number | null): boolean {
		return status !== null && status >= 200 && status < 300;
	}

	let responseContentType = $derived.by(() => {
		if (!selectedAttempt) return '';
		const headers = parseHeadersJson(selectedAttempt.response_headers_json);
		const found = headers.find(([name]) => name.toLowerCase() === 'content-type');
		return found?.[1] ?? '';
	});

	let requestHeaders = $derived(
		selectedAttempt ? parseHeadersJson(selectedAttempt.request_headers_json) : []
	);
	let responseHeaders = $derived(
		selectedAttempt ? parseHeadersJson(selectedAttempt.response_headers_json) : []
	);

	let lastResult = $derived.by(() => {
		if (!delivery) return '—';
		if (delivery.last_http_status !== null) return statusLine(delivery.last_http_status);
		if (delivery.last_error) return delivery.last_error;
		return '—';
	});

	function selectAttempt(attemptId: string) {
		selectedAttemptId = attemptId;
	}

	function selectScheduled() {
		selectedAttemptId = null;
	}

	async function retryNow() {
		if (!delivery || actionBusy) return;
		actionBusy = 'retry';
		actionError = null;
		statusMessage = null;
		try {
			const res = await api.deliveries.retry(delivery.id);
			applyData({ delivery: res.delivery, attempts }, false);
			statusMessage =
				delivery.status === 'attempting'
					? 'Attempt started.'
					: `Retry started for ${res.delivery.destination_name}.`;
			actionError = null;
			void load(false);
		} catch (err) {
			if (err instanceof ApiError && err.isConflict) {
				actionError = 'An attempt is already in progress for this delivery.';
				void load(false);
			} else {
				actionError = `Couldn't start a retry. ${errorMessage(err)}`;
			}
		} finally {
			actionBusy = null;
		}
	}

	async function sendAgain() {
		await doRetry();
	}

	async function doRetry() {
		if (!delivery) return;
		const res = await api.deliveries.retry(delivery.id);
		data = { delivery: res.delivery, attempts };
		sendAgainOpen = false;
		statusMessage = 'Delivery queued to send again.';
		void load(false);
	}

	async function stopRetries() {
		if (!delivery) return;
		const res = await api.deliveries.stop(delivery.id);
		data = { delivery: res.delivery, attempts };
		stopOpen = false;
		statusMessage = 'Retries stopped. The delivery moved to dead letters.';
		void load(false);
	}

	function downloadAttemptJson() {
		if (!selectedAttempt || !delivery) return;
		downloadJson(`attempt-${selectedAttempt.attempt_no}-${delivery.id}.json`, {
			delivery_id: delivery.id,
			attempt: selectedAttempt
		});
	}

	function downloadDeliveryJson() {
		if (!delivery || !data) return;
		downloadJson(`delivery-${delivery.id}.json`, { delivery, attempts });
	}
</script>

{#if loading && !delivery}
	<div class="page page-narrow">
		<div class="stack" aria-busy="true">
			<p class="sr-only" role="status">Loading delivery…</p>
			<Skeleton width="200px" height="14px" />
			<Skeleton width="360px" height="30px" />
			<Skeleton width="100%" height="150px" radius="8px" />
			<Skeleton width="100%" height="280px" radius="8px" />
		</div>
	</div>
{:else if notFound}
	<div class="page page-narrow">
		<div class="panel">
			<EmptyState icon="deliveries" title="Delivery not found." centered>
				It may have been deleted.
				{#snippet actions()}
					<a class="btn btn-primary" href="/deliveries">Back to deliveries</a>
				{/snippet}
			</EmptyState>
		</div>
	</div>
{:else if error && !delivery}
	<div class="page page-narrow">
		<Alert tone="danger" title="Couldn't load this delivery">
			{errorMessage(error)}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => reloadTick++}>Try again</Button>
			{/snippet}
		</Alert>
	</div>
{:else if delivery}
	<div class="page page-narrow">
		<PageHeader
			title={delivery.destination_name}
			crumbs={[{ label: 'Deliveries', href: '/deliveries' }, { label: delivery.id }]}
		>
			{#snippet meta()}
				<div class="stack-sm">
					<div class="row">
						<StatusChip
							status={delivery.status}
							used={delivery.automatic_attempts_used}
							max={delivery.max_attempts}
						/>
						<span class="small muted">
							Event
							<a class="mono" href="/events/{delivery.event_id}?back=/deliveries/{delivery.id}">
								{delivery.event.method}
								{delivery.event.path || '/'}
							</a>
						</span>
						<span class="mono xs muted break">{delivery.event.id}</span>
					</div>
				</div>
			{/snippet}
			{#snippet actions()}
				{#if delivery.status === 'dead'}
					<Button
						variant="primary"
						busy={actionBusy === 'retry'}
						busyLabel="Starting attempt…"
						onclick={retryNow}
					>
						<Icon name="refresh" size={16} /> Retry now
					</Button>
				{:else if delivery.status === 'delivered'}
					<Button variant="secondary" onclick={() => (sendAgainOpen = true)}>
						<Icon name="refresh" size={16} /> Send again
					</Button>
				{:else if delivery.status === 'attempting'}
					<Button variant="secondary" disabled title="An attempt is in progress">
						Attempt in progress
					</Button>
				{:else}
					<Button
						variant="secondary"
						busy={actionBusy === 'retry'}
						busyLabel="Starting attempt…"
						onclick={retryNow}
					>
						<Icon name="refresh" size={16} /> Retry now
					</Button>
				{/if}
				{#if delivery.status === 'queued' || delivery.status === 'attempting' || delivery.status === 'retrying'}
					<Button variant="quiet-danger" onclick={() => (stopOpen = true)}>
						<Icon name="pause" size={16} /> Stop retries
					</Button>
				{/if}
				<Button
					variant="secondary"
					onclick={downloadDeliveryJson}
					ariaLabel="Download delivery JSON"
				>
					<Icon name="download" size={16} /> JSON
				</Button>
			{/snippet}
		</PageHeader>

		{#if actionError}
			<Alert tone="danger" title="Action failed">
				{actionError}
				{#if delivery.status !== 'attempting'}
					<div class="alert-actions">
						<Button variant="secondary" size="sm" onclick={retryNow}>Try again</Button>
					</div>
				{/if}
			</Alert>
		{/if}
		{#if statusMessage}
			<Alert tone="success" role="status">{statusMessage}</Alert>
		{/if}
		{#if delivery.status === 'attempting'}
			<Alert tone="info">
				An attempt is in flight right now. Wait for it to finish before retrying.
			</Alert>
		{/if}

		<section class="panel" aria-labelledby="summary-title">
			<div class="panel-head">
				<h2 id="summary-title">Summary</h2>
				<span class="small muted">
					{#if delivery.status === 'retrying'}
						Retrying — automatic attempt {delivery.automatic_attempts_used} of {delivery.max_attempts}
						failed
					{:else if delivery.status === 'dead'}
						{failureText(delivery.dead_reason, delivery.last_error, delivery.last_http_status)}
					{:else if delivery.status === 'delivered'}
						Last attempt returned {statusLine(delivery.last_http_status ?? 200)}
					{:else if delivery.status === 'attempting'}
						Attempt in progress
					{:else}
						Waiting for the first attempt
					{/if}
				</span>
			</div>
			<div class="panel-body stack-sm">
				<dl class="dl-grid cols-2">
					<div class="dl-item">
						<dt>Delivery ID</dt>
						<dd class="row-nowrap">
							<span class="mono break">{delivery.id}</span>
							<CopyButton value={delivery.id} label="Copy delivery ID" size={14} />
						</dd>
					</div>
					<div class="dl-item">
						<dt>Endpoint</dt>
						<dd>
							<a href="/endpoints/{delivery.event.endpoint_id}">{delivery.event.endpoint_slug}</a>
						</dd>
					</div>
					<div class="dl-item">
						<dt>Destination</dt>
						<dd>
							<a href="/destinations/{delivery.destination_id}">{delivery.destination_name}</a>
							<div class="mono xs muted break">{delivery.destination_url}</div>
						</dd>
					</div>
					<div class="dl-item">
						<dt>Event</dt>
						<dd>
							<a href="/events/{delivery.event_id}?back=/deliveries/{delivery.id}">
								{delivery.event.method}
								{delivery.event.path || '/'}
							</a>
						</dd>
					</div>
					<div class="dl-item">
						<dt>Attempts</dt>
						<dd class="mono num">
							{pluralize(delivery.attempts_total, 'attempt')} · {delivery.automatic_attempts_used} of
							{delivery.max_attempts}
							automatic
						</dd>
					</div>
					<div class="dl-item">
						<dt>Created</dt>
						<dd><TimeText ms={delivery.created_at_ms} mode="absolute" zone /></dd>
					</div>
					<div class="dl-item">
						<dt>Next retry</dt>
						<dd>
							{#if delivery.next_attempt_at_ms && (delivery.status === 'retrying' || delivery.status === 'queued')}
								<TimeText ms={delivery.next_attempt_at_ms} mode="clock" /> ·
								<TimeText ms={delivery.next_attempt_at_ms} />
							{:else}
								—
							{/if}
						</dd>
					</div>
					<div class="dl-item">
						<dt>Last result</dt>
						<dd class="break">{lastResult}</dd>
					</div>
				</dl>
				<p class="small muted">
					Origin <span class="mono">{delivery.origin}</span> · Route
					<span class="mono">{delivery.route_id}</span>
					{#if delivery.status === 'retrying' || delivery.status === 'dead'}
						· Retry now makes one immediate manual attempt; manual attempts don't count against Max
						attempts.
					{/if}
				</p>
			</div>
		</section>

		<div class="detail-grid">
			<section class="panel" aria-labelledby="timeline-title">
				<div class="panel-head">
					<h2 id="timeline-title">Attempts</h2>
					<span class="small mono muted">{attempts.length} recorded</span>
				</div>
				<ol class="timeline">
					{#each attempts as attempt (attempt.id)}
						<li>
							<button
								type="button"
								class="timeline-item"
								aria-current={selectedAttemptId === attempt.id ? 'true' : undefined}
								onclick={() => selectAttempt(attempt.id)}
							>
								<span class="timeline-no mono">#{attempt.attempt_no}</span>
								<span class="grow stack-tight">
									<span class="row">
										<span class="strong small">Attempt {attempt.attempt_no}</span>
										{#if attempt.manual}<span class="chip chip-neutral">Manual</span>{/if}
										<span
											class="chip chip-{isSuccess(attempt.http_status)
												? 'success'
												: attempt.finished_at_ms === null
													? 'info'
													: 'danger'}"
										>
											{attemptOutcome(attempt)}
										</span>
									</span>
									<span class="xs muted">
										<TimeText ms={attempt.started_at_ms} mode="clock" /> ·
										{attempt.duration_ms !== null
											? formatDuration(attempt.duration_ms)
											: 'in progress'}
									</span>
								</span>
							</button>
						</li>
					{/each}
					{#if delivery.next_attempt_at_ms && (delivery.status === 'retrying' || delivery.status === 'queued')}
						<li>
							<button
								type="button"
								class="timeline-item scheduled"
								aria-current={selectedAttemptId === null ? 'true' : undefined}
								onclick={selectScheduled}
							>
								<span class="timeline-no"><Icon name="clock" size={15} /></span>
								<span class="grow stack-tight">
									<span class="row">
										<span class="strong small">{scheduledLabel}</span>
										<span class="chip chip-warning">Scheduled</span>
									</span>
									<span class="xs muted">
										At <TimeText ms={delivery.next_attempt_at_ms} mode="clock" /> ·
										<TimeText ms={delivery.next_attempt_at_ms} />
									</span>
								</span>
							</button>
						</li>
					{/if}
					{#if attempts.length === 0 && !delivery.next_attempt_at_ms}
						<li class="timeline-empty small muted">No attempts yet.</li>
					{/if}
				</ol>
			</section>

			<section class="panel" aria-labelledby="attempt-title" aria-live="polite">
				<div class="panel-head">
					<h2 id="attempt-title">
						{#if selectedAttempt}
							Attempt {selectedAttempt.attempt_no} · {attemptOutcome(selectedAttempt)}
						{:else if delivery.next_attempt_at_ms && (delivery.status === 'retrying' || delivery.status === 'queued')}
							{scheduledLabel}
						{:else}
							Attempt detail
						{/if}
					</h2>
					{#if selectedAttempt}
						<button type="button" class="btn btn-secondary" onclick={downloadAttemptJson}>
							<Icon name="download" size={16} /> Attempt JSON
						</button>
					{/if}
				</div>

				{#if selectedAttempt}
					<div class="panel-body stack-lg">
						<section class="stack-sm">
							<h3 class="section-title">Request</h3>
							<p class="mono small break">POST {delivery.destination_url}</p>
							<p class="xs muted">
								Started <TimeText ms={selectedAttempt.started_at_ms} mode="absolute" zone millis /> ·
								{selectedAttempt.manual ? 'Manual attempt' : 'Automatic attempt'} · Duration {selectedAttempt.duration_ms !==
								null
									? formatDuration(selectedAttempt.duration_ms)
									: 'in progress'}
							</p>
							<dl class="dl-grid cols-2">
								<div class="dl-item">
									<dt>Body size</dt>
									<dd class="mono">{formatBytes(selectedAttempt.request_body_bytes)}</dd>
								</div>
								<div class="dl-item">
									<dt>Body SHA-256</dt>
									<dd class="mono break">{selectedAttempt.request_body_sha256 || '—'}</dd>
								</div>
							</dl>
							{#if requestHeaders.length > 0}
								<div class="table-wrap">
									<table class="kv">
										<caption class="sr-only">Request headers as sent</caption>
										<tbody>
											{#each requestHeaders as [name, value], i (i)}
												<tr>
													<th scope="row">{name}</th>
													<td class="break">{value}</td>
												</tr>
											{/each}
										</tbody>
									</table>
								</div>
							{:else}
								<p class="small muted">No request headers were captured.</p>
							{/if}
							<p class="xs muted">
								Request snapshot as sent after transform. The original event is on the <a
									href="/events/{delivery.event_id}?back=/deliveries/{delivery.id}"
								>
									event page
								</a>.
							</p>
						</section>

						<section class="stack-sm">
							<h3 class="section-title">Response</h3>
							{#if selectedAttempt.http_status !== null}
								<p class="row">
									<span
										class="chip chip-{isSuccess(selectedAttempt.http_status)
											? 'success'
											: 'danger'}"
									>
										<Icon
											name={isSuccess(selectedAttempt.http_status) ? 'check-circle' : 'x-circle'}
											size={13}
										/>
										{statusLine(selectedAttempt.http_status)}
									</span>
									<span class="small muted">in {formatDuration(selectedAttempt.duration_ms)}</span>
								</p>
								{#if responseHeaders.length > 0}
									<div class="table-wrap">
										<table class="kv">
											<caption class="sr-only">Response headers</caption>
											<tbody>
												{#each responseHeaders as [name, value], i (i)}
													<tr>
														<th scope="row">{name}</th>
														<td class="break">{value}</td>
													</tr>
												{/each}
											</tbody>
										</table>
									</div>
								{/if}
								<JsonViewer
									label="Response body"
									text={selectedAttempt.response_body_text}
									base64={selectedAttempt.response_body_base64}
									fullSize={selectedAttempt.response_body_bytes ?? 0}
									contentType={responseContentType}
									compact
									filenameBase="attempt-{delivery.id}-{selectedAttempt.attempt_no}-response"
									hint={selectedAttempt.response_truncated
										? `Response body was truncated to ${formatBytes(selectedAttempt.response_body_bytes)} when it was stored.`
										: undefined}
								/>
							{:else if selectedAttempt.error_message || selectedAttempt.error_code}
								<Alert
									tone="danger"
									title={selectedAttempt.error_code
										? selectedAttempt.error_code.replaceAll('_', ' ')
										: 'Transport error'}
								>
									<div class="stack-sm">
										<p>
											{selectedAttempt.error_message ??
												'No response was received from the destination.'}
										</p>
										<p class="small muted">
											Check the destination URL, that the service is listening, and that it answers
											within the timeout.
										</p>
									</div>
								</Alert>
							{:else}
								<p class="small muted">No response yet. This attempt is still in progress.</p>
							{/if}
						</section>

						{#if selectedAttempt.finished_at_ms}
							<p class="xs muted">
								Finished <TimeText
									ms={selectedAttempt.finished_at_ms}
									mode="absolute"
									zone
									millis
								/>
								{#if selectedAttempt.duration_ms !== null}· took {formatDuration(
										selectedAttempt.duration_ms
									)}{/if}
								· Attempt ID <span class="mono">{selectedAttempt.id}</span>
							</p>
						{/if}
					</div>
				{:else if delivery.next_attempt_at_ms && (delivery.status === 'retrying' || delivery.status === 'queued')}
					<div class="panel-body stack">
						<p>
							{scheduledLabel} for
							<TimeText ms={delivery.next_attempt_at_ms} mode="absolute" zone /> (<TimeText
								ms={delivery.next_attempt_at_ms}
							/>). No request has been sent for it yet.
						</p>
						<div>
							<Button
								variant="secondary"
								busy={actionBusy === 'retry'}
								busyLabel="Starting attempt…"
								onclick={retryNow}
							>
								<Icon name="refresh" size={15} /> Retry now
							</Button>
						</div>
					</div>
				{:else}
					<div class="panel-body">
						<p class="small muted">Select an attempt to inspect its request and response.</p>
					</div>
				{/if}
			</section>
		</div>
	</div>

	<ConfirmDialog
		bind:open={sendAgainOpen}
		title="Send this delivery again?"
		body={`PostHook will send the same payload to ${hostOf(delivery.destination_url)} now. The destination may process it twice.`}
		confirmLabel="Send again"
		busyLabel="Starting attempt…"
		tone="primary"
		onconfirm={sendAgain}
		onclose={() => (sendAgainOpen = false)}
	/>

	<ConfirmDialog
		bind:open={stopOpen}
		title="Stop retrying this delivery?"
		body="It moves to dead letters and PostHook won't try again automatically. An attempt already in flight can't be recalled."
		confirmLabel="Stop retries"
		busyLabel="Stopping…"
		onconfirm={stopRetries}
		onclose={() => (stopOpen = false)}
	/>
{/if}

<style>
	.detail-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-5);
		align-items: start;
	}

	@media (min-width: 1152px) {
		.detail-grid {
			grid-template-columns: 320px minmax(0, 1fr);
		}
	}

	.timeline {
		display: flex;
		flex-direction: column;
	}

	.timeline > li {
		border-bottom: 1px solid var(--color-hairline);
	}

	.timeline > li:last-child {
		border-bottom: 0;
	}

	.timeline-item {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		width: 100%;
		padding: var(--space-3) var(--space-4);
		border: 0;
		border-inline-start: 2px solid transparent;
		background: transparent;
		color: var(--color-ink);
		text-align: left;
	}

	.timeline-item:hover {
		background: var(--color-hover);
	}

	.timeline-item[aria-current='true'] {
		background: var(--color-accent-soft);
		border-inline-start-color: var(--color-accent);
	}

	.timeline-no {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 28px;
		height: 24px;
		border-radius: var(--radius-sm);
		background: var(--color-sunken);
		font-size: var(--text-mono-xs);
		font-weight: var(--weight-medium);
		flex: 0 0 auto;
	}

	.timeline-empty {
		padding: var(--space-4);
	}

	@media (max-width: 767px) {
		.timeline-item {
			min-height: 56px;
		}
	}
</style>
