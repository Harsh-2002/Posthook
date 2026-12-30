<script lang="ts">
	import { api, ApiError, errorMessage } from '../api/client.ts';
	import { buildCurl } from '../curl.ts';
	import { copyText, downloadJson } from '../download.ts';
	import {
		failureText,
		formatBytes,
		formatNumber,
		hostOf,
		httpStatusLabel,
		pluralize,
		signatureDescription
	} from '../format.ts';
	import { parseQueryString } from '../json.ts';
	import { watchStream, type StreamEvent } from '../stores/stream.svelte.ts';
	import type { Endpoint, EventDetailResponse, ReplayResult } from '../types.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import CopyButton from './CopyButton.svelte';
	import EmptyState from './EmptyState.svelte';
	import Icon from './Icon.svelte';
	import JsonViewer from './JsonViewer.svelte';
	import MethodBadge from './MethodBadge.svelte';
	import ReplayDialog from './ReplayDialog.svelte';
	import SignatureChip from './SignatureChip.svelte';
	import Skeleton from './Skeleton.svelte';
	import StatusChip from './StatusChip.svelte';
	import TimeText from './TimeText.svelte';

	interface Props {
		eventId: string;
		embedded?: boolean;
		backHref?: string;
		routesHref?: string;
		live?: boolean;
		onclose?: () => void;
		onopenfull?: () => void;
		onreplayed?: () => void;
	}
	let {
		eventId,
		embedded = false,
		backHref = '/endpoints',
		routesHref,
		live = true,
		onclose,
		onopenfull,
		onreplayed
	}: Props = $props();

	const uid = $props.id();
	type Tab = 'body' | 'headers' | 'query' | 'fanout';

	let data = $state.raw<EventDetailResponse | null>(null);
	let endpoint = $state.raw<Endpoint | null>(null);
	let loading = $state(true);
	let error = $state<ApiError | null>(null);
	let notFound = $state(false);
	let reloadTick = $state(0);
	let tab = $state<Tab>('body');
	let replayOpen = $state(false);
	let statusMessage = $state<string | null>(null);
	let curlCopied = $state(false);
	let tabButtons: Record<string, HTMLButtonElement | undefined> = {};
	let mounted = true;

	let event = $derived(data?.event ?? null);
	let deliveries = $derived(data?.deliveries ?? []);
	let ingressUrl = $derived(
		endpoint?.ingress_url ??
			(typeof location !== 'undefined' && event ? `${location.origin}/${event.endpoint_slug}` : '')
	);
	let resolvedRoutesHref = $derived(
		routesHref ?? (event ? `/endpoints/${event.endpoint_id}?tab=routes` : '/endpoints')
	);

	let headers = $derived(event?.headers ?? []);
	let queryPairs = $derived<[string, string][]>(event ? parseQueryString(event.query) : []);

	let fanoutSummary = $derived.by(() => {
		if (!event) return '';
		if (deliveries.length === 0) return 'No deliveries created';
		const delivered = deliveries.filter((d) => d.status === 'delivered').length;
		const dead = deliveries.filter((d) => d.status === 'dead').length;
		const active = deliveries.length - delivered - dead;
		const parts: string[] = [];
		if (delivered) parts.push(`${delivered} delivered`);
		if (active) parts.push(`${active} in progress`);
		if (dead) parts.push(`${dead} dead`);
		return `${pluralize(deliveries.length, 'delivery', 'deliveries')}: ${parts.join(', ')}`;
	});

	let tabs = $derived([
		{ id: 'body' as const, label: 'Body' },
		{ id: 'headers' as const, label: `Headers (${headers.length})` },
		{ id: 'query' as const, label: `Query (${queryPairs.length})` },
		{ id: 'fanout' as const, label: `Fan-out (${deliveries.length})` }
	]);

	async function load(showSkeleton = true) {
		const id = eventId;
		if (showSkeleton) {
			loading = true;
			data = null;
			endpoint = null;
			error = null;
			notFound = false;
		}
		try {
			const res = await api.events.get(id);
			if (!mounted || id !== eventId) return;
			data = res;
			error = null;
			notFound = false;
			try {
				const ep = await api.endpoints.get(res.event.endpoint_id);
				if (mounted && id === eventId) endpoint = ep.endpoint;
			} catch {
				// ingress URL falls back to the current origin
			}
		} catch (err) {
			if (!mounted || id !== eventId) return;
			const apiErr =
				err instanceof ApiError ? err : new ApiError('unknown', errorMessage(err), 500);
			if (apiErr.status === 404 || apiErr.status === 410) {
				notFound = true;
			} else if (!data) {
				error = apiErr;
			}
		} finally {
			if (mounted && id === eventId) loading = false;
		}
	}

	$effect(() => {
		mounted = true;
		const id = eventId;
		const tick = reloadTick;
		void id;
		void tick;
		tab = 'body';
		statusMessage = null;
		data = null;
		loading = true;
		error = null;
		notFound = false;
		void load(true);
		return () => {
			mounted = false;
		};
	});

	$effect(() => {
		if (!live) return;
		const id = eventId;
		const stop = watchStream(
			['delivery.updated'],
			(evt: StreamEvent) => {
				if (evt.type === 'delivery.updated') {
					const update = evt.data as { event_id?: string } | null;
					if (update?.event_id && update.event_id !== id) return;
				}
				if (mounted && id === eventId) void load(false);
			},
			120
		);
		return stop;
	});

	async function copyCurl() {
		if (!event) return;
		const ok = await copyText(buildCurl(event, ingressUrl));
		if (ok) {
			curlCopied = true;
			setTimeout(() => (curlCopied = false), 2000);
		}
	}

	function downloadEventJson() {
		if (!event || !data) return;
		downloadJson(`event-${event.id}.json`, { event, deliveries: data.deliveries });
	}

	function onReplayed(result: ReplayResult, label: string) {
		statusMessage =
			result.skipped > 0
				? `${label} ${pluralize(result.skipped, 'event')} skipped as an active duplicate.`
				: label;
		// Refresh the fan-out in place without resetting the active tab or clearing the status.
		void load(false);
		onreplayed?.();
	}

	function selectTab(next: Tab, focus = false) {
		tab = next;
		if (focus) tabButtons[next]?.focus();
	}

	function onTabKeydown(index: number, key: string) {
		const nextIndex =
			key === 'ArrowRight'
				? (index + 1) % tabs.length
				: key === 'ArrowLeft'
					? (index - 1 + tabs.length) % tabs.length
					: key === 'Home'
						? 0
						: key === 'End'
							? tabs.length - 1
							: -1;
		if (nextIndex < 0) return;
		selectTab(tabs[nextIndex].id, true);
	}

	function copyAllHeaders() {
		return headers.map(([name, value]) => `${name}: ${value}`).join('\n');
	}

	function copyAllQuery() {
		return queryPairs.map(([k, v]) => `${k}=${v}`).join('\n');
	}
</script>

<div class="inspector {embedded ? 'embedded' : ''}">
	{#if loading}
		<div class="stack" aria-busy="true">
			<p class="sr-only" role="status">Loading event…</p>
			<Skeleton width="60%" height="28px" />
			<Skeleton width="40%" height="14px" />
			<div class="row">
				<Skeleton width="110px" height="24px" />
				<Skeleton width="150px" height="24px" />
				<Skeleton width="90px" height="24px" />
			</div>
			<Skeleton width="100%" height="36px" />
			<Skeleton width="100%" height="240px" radius="8px" />
		</div>
	{:else if notFound}
		<EmptyState icon="search" title="Event not found or expired." centered>
			It may have been deleted by retention, or the link is wrong.
			{#snippet actions()}
				<a class="btn btn-primary" href={backHref}>Back to endpoints</a>
			{/snippet}
		</EmptyState>
	{:else if error && !event}
		<Alert tone="danger" title="Couldn't load this event">
			{errorMessage(error)}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => reloadTick++}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if event}
		<header class="insp-head">
			<div class="insp-title-row">
				<div class="insp-title">
					{#if embedded}
						<h2 class="insp-h" tabindex="-1">
							<MethodBadge method={event.method} />
							<span class="mono insp-path">{event.path || '/'}</span>
						</h2>
					{:else}
						<h1 class="insp-h">
							<MethodBadge method={event.method} />
							<span class="mono insp-path">{event.path || '/'}</span>
						</h1>
					{/if}
					<div class="insp-meta">
						<span class="row-nowrap meta-id">
							<span class="mono xs break">{event.id}</span>
							<CopyButton value={event.id} label="Copy event ID" size={14} />
						</span>
						<TimeText
							ms={event.received_at_ms}
							mode="absolute"
							zone
							millis
							class="small meta-item"
						/>
						<a class="small meta-item" href="/endpoints/{event.endpoint_id}">
							{event.endpoint_name}
						</a>
						<span class="mono small meta-item">{formatBytes(event.body_size)}</span>
						{#if event.content_type}
							<span class="mono small break meta-item">{event.content_type}</span>
						{/if}
					</div>
				</div>
				<div class="row insp-actions">
					<Button variant="primary" onclick={() => (replayOpen = true)}>
						<Icon name="rotate" size={16} /> Replay
					</Button>
					<button type="button" class="btn btn-secondary" onclick={copyCurl}>
						<Icon name={curlCopied ? 'check' : 'code'} size={16} />
						{curlCopied ? 'Copied' : 'Copy as cURL'}
					</button>
					<button type="button" class="btn btn-secondary" onclick={downloadEventJson}>
						<Icon name="download" size={16} /> JSON
					</button>
					{#if embedded && onopenfull}
						<a class="btn btn-ghost" href="/events/{event.id}">Open full view</a>
					{/if}
					{#if embedded && onclose}
						<button
							type="button"
							class="btn btn-ghost btn-icon"
							aria-label="Close inspector"
							onclick={onclose}
						>
							<Icon name="close" size={16} />
						</button>
					{/if}
				</div>
			</div>

			<div class="summary-strip">
				<span class="summary-item">
					<SignatureChip state={event.signature_state} />
					<span class="small muted">
						{signatureDescription(event.signature_state, event.signature_preset)}
					</span>
				</span>
				<button type="button" class="summary-link small" onclick={() => selectTab('fanout')}>
					{fanoutSummary}
				</button>
				{#if event.duplicate_count > 0}
					<span class="summary-item small muted">
						Duplicate ×{formatNumber(event.duplicate_count)}
					</span>
				{/if}
				{#if event.event_type}
					<span class="summary-item small muted">
						Type <span class="mono">{event.event_type}</span>
					</span>
				{/if}
				{#if event.external_id}
					<span class="summary-item small muted">
						ID <span class="mono break">{event.external_id}</span>
					</span>
				{/if}
			</div>

			{#if statusMessage}
				<Alert tone="success" role="status">{statusMessage}</Alert>
			{/if}
		</header>

		<div class="tablist" role="tablist" aria-label="Event details">
			{#each tabs as t, i (t.id)}
				<button
					bind:this={tabButtons[t.id]}
					type="button"
					role="tab"
					id="{uid}-tab-{t.id}"
					class="tab"
					aria-selected={tab === t.id}
					aria-controls="{uid}-panel-{t.id}"
					tabindex={tab === t.id ? 0 : -1}
					onclick={() => selectTab(t.id)}
					onkeydown={(e) => {
						if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
							e.preventDefault();
							onTabKeydown(i, e.key);
						}
					}}
				>
					{t.label}
				</button>
			{/each}
		</div>

		<div
			class="insp-panel"
			role="tabpanel"
			id="{uid}-panel-{tab}"
			aria-labelledby="{uid}-tab-{tab}"
			tabindex="0"
		>
			{#if tab === 'body'}
				<JsonViewer
					label="Request body"
					text={event.body_text}
					base64={event.body_base64}
					fullSize={event.body_size}
					contentType={event.content_type}
					downloadUrl={api.events.bodyUrl(event.id)}
					filenameBase="body-{event.id}"
				/>
			{:else if tab === 'headers'}
				{#if headers.length === 0}
					<p class="muted small">No headers captured.</p>
				{:else}
					<div class="row justify-end">
						<CopyButton value={copyAllHeaders()} text="Copy all headers" label="Copy all headers" />
					</div>
					<div class="table-wrap">
						<table class="kv">
							<caption class="sr-only">Request headers ({headers.length})</caption>
							<tbody>
								{#each headers as [name, value], i (i)}
									<tr>
										<th scope="row">{name}</th>
										<td>
											<div class="kv-value">
												<span class="break">{value}</span>
												<CopyButton {value} label="Copy {name} value" size={14} />
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			{:else if tab === 'query'}
				{#if queryPairs.length === 0}
					<p class="muted small">No query parameters.</p>
				{:else}
					<div class="row justify-end">
						<CopyButton
							value={copyAllQuery()}
							text="Copy all parameters"
							label="Copy all query parameters"
						/>
					</div>
					<div class="table-wrap">
						<table class="kv">
							<caption class="sr-only">Query parameters ({queryPairs.length})</caption>
							<tbody>
								{#each queryPairs as [name, value], i (i)}
									<tr>
										<th scope="row">{name}</th>
										<td>
											<div class="kv-value">
												<span class="break">{value}</span>
												<CopyButton {value} label="Copy {name} value" size={14} />
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			{:else if tab === 'fanout'}
				{#if deliveries.length === 0}
					<div class="fanout-empty">
						<p class="strong">No routes matched this event when it arrived.</p>
						<p class="small muted">
							Replay sends this event again using the routes enabled now. Add one on the Routes tab.
						</p>
						<a class="btn btn-secondary btn-sm" href={resolvedRoutesHref}>Go to routes</a>
					</div>
				{:else}
					<ul class="fanout-list">
						{#each deliveries as d (d.id)}
							<li class="fanout-item">
								<div class="fanout-main stack-tight">
									<div class="row">
										<a class="row-link" href="/deliveries/{d.id}">{d.destination_name}</a>
										<StatusChip
											status={d.status}
											used={d.automatic_attempts_used}
											max={d.max_attempts}
										/>
									</div>
									<p class="small muted break">
										{hostOf(d.destination_url)} · Attempts {d.attempts_total} of {d.max_attempts}
										{#if d.last_http_status !== null}· Last status {httpStatusLabel(
												d.last_http_status
											)}{/if}
										{#if d.next_attempt_at_ms && d.status === 'retrying'}
											· Next <TimeText ms={d.next_attempt_at_ms} />
										{/if}
									</p>
									{#if d.dead_reason || d.last_error || d.last_http_status !== null}
										<p class="small danger break">
											{failureText(d.dead_reason, d.last_error, d.last_http_status)}
										</p>
									{/if}
								</div>
								<a class="btn btn-secondary btn-sm" href="/deliveries/{d.id}">
									Open delivery <Icon name="chevron-right" size={14} />
								</a>
							</li>
						{/each}
					</ul>
					<p class="small muted">Replay sends this event again using the routes enabled now.</p>
				{/if}
			{/if}
		</div>

		<ReplayDialog
			bind:open={replayOpen}
			eventId={event.id}
			endpointId={event.endpoint_id}
			routesHref={resolvedRoutesHref}
			onclose={() => (replayOpen = false)}
			onreplayed={onReplayed}
		/>
	{/if}
</div>

<style>
	.inspector {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.insp-head {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}

	.insp-title-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-4);
		flex-wrap: wrap;
	}

	.insp-title {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
		flex: 1 1 320px;
	}

	.insp-h {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		font-size: var(--text-xl);
		line-height: var(--leading-xl);
		letter-spacing: -0.01em;
		font-weight: var(--weight-semibold);
		min-width: 0;
	}

	.insp-h:focus {
		outline: none;
	}

	.insp-path {
		font-size: inherit;
		overflow-wrap: anywhere;
		word-break: break-word;
		min-width: 0;
	}

	.insp-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: var(--space-3);
		row-gap: var(--space-2);
		color: var(--color-ink-soft);
		min-width: 0;
	}

	.meta-item,
	.meta-id {
		min-width: 0;
	}

	.insp-actions {
		flex: 0 0 auto;
		max-width: 100%;
		min-width: 0;
	}

	.summary-strip {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		flex-wrap: wrap;
		padding: var(--space-2) var(--space-3);
		background: var(--color-surface);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-control);
	}

	.summary-item {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}

	.summary-link {
		background: none;
		border: 0;
		padding: 0;
		color: var(--color-accent);
		text-decoration: underline;
		text-underline-offset: 2px;
		text-align: left;
	}

	.summary-link:hover {
		color: var(--color-accent-hover);
	}

	@media (pointer: coarse) {
		.summary-link {
			display: inline-flex;
			align-items: center;
			min-height: var(--target-coarse);
			padding-inline: var(--space-2);
			margin-inline: calc(-1 * var(--space-2));
		}
	}

	.insp-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}

	.insp-panel:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 4px;
		border-radius: var(--radius-sm);
	}

	.kv-value {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.kv-value > span {
		flex: 1 1 auto;
		min-width: 0;
	}

	.fanout-empty {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-2);
		padding: var(--space-4);
		background: var(--color-surface);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-surface);
	}

	.fanout-list {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-surface);
		background: var(--color-surface);
	}

	.fanout-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--color-hairline);
	}

	.fanout-item:last-child {
		border-bottom: 0;
	}

	.fanout-main {
		flex: 1 1 260px;
	}

	.danger {
		color: var(--color-danger);
	}

	.embedded .insp-h {
		font-size: var(--text-md);
		line-height: var(--leading-md);
	}

	.embedded .insp-path {
		font-size: var(--text-md);
	}

	@media (max-width: 767px) {
		.insp-title {
			flex-basis: 100%;
		}

		.insp-h {
			font-size: var(--text-lg);
			line-height: var(--leading-lg);
		}
	}

	@media (max-width: 479px) {
		.insp-actions {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			width: 100%;
		}

		.insp-actions :global(.btn) {
			width: 100%;
			min-height: var(--target-coarse);
			padding-inline: var(--space-2);
			white-space: normal;
		}

		.insp-actions :global(.btn:last-child:nth-child(odd)) {
			grid-column: 1 / -1;
		}
	}
</style>
