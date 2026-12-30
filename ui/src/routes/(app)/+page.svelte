<script lang="ts">
	import { api, errorMessage } from '#lib/api/client.ts';
	import { failureText, formatClock, formatNumber, formatRelative } from '#lib/format.ts';
	import { prefs } from '#lib/stores/prefs.svelte.ts';
	import { stream, streamStatusLabel, watchStream } from '#lib/stores/stream.svelte.ts';
	import { toasts } from '#lib/stores/toasts.svelte.ts';
	import type { DeliverySummary, Endpoint, Overview } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import CreateEndpointDialog from '#lib/components/CreateEndpointDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import MethodBadge from '#lib/components/MethodBadge.svelte';
	import Onboarding from '#lib/components/Onboarding.svelte';
	import OutcomeChart from '#lib/components/OutcomeChart.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ReceivedChart from '#lib/components/ReceivedChart.svelte';
	import SecretDialog from '#lib/components/SecretDialog.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';
	import UrlText from '#lib/components/UrlText.svelte';

	setTitle('Overview');

	let phase = $state<'loading' | 'error' | 'onboarding' | 'dashboard'>('loading');
	let bootError = $state<string | null>(null);
	let endpoints = $state.raw<Endpoint[]>([]);
	let overview = $state.raw<Overview | null>(null);
	let overviewError = $state<string | null>(null);
	let flashIds = $state<Record<string, boolean>>({});
	let reloadTick = $state(0);
	let mounted = true;

	let createOpen = $state(false);
	let createdSecret = $state<{ endpoint: Endpoint; secret: string } | null>(null);
	let secretOpen = $state(false);

	async function loadOverview(showSkeleton: boolean) {
		if (showSkeleton) {
			overview = null;
			overviewError = null;
		}
		try {
			const data = await api.overview.get();
			overview = data;
			overviewError = null;
		} catch (err) {
			overviewError = errorMessage(err);
		}
	}

	async function boot() {
		phase = 'loading';
		bootError = null;
		try {
			const eps = await api.endpoints.list();
			if (!mounted) return;
			endpoints = eps.data;
			if (eps.data.length === 0) {
				phase = 'onboarding';
				return;
			}
			phase = 'dashboard';
			await loadOverview(true);
		} catch (err) {
			if (!mounted) return;
			bootError = errorMessage(err);
			phase = 'error';
		}
	}

	$effect(() => {
		mounted = true;
		void reloadTick;
		void boot();
		return () => {
			mounted = false;
		};
	});

	function flashNew(prev: Overview | null, next: Overview) {
		if (!prev) return;
		const known = new Set(prev.recent_events.map((e) => e.id));
		const fresh = next.recent_events.filter((e) => !known.has(e.id)).map((e) => e.id);
		if (fresh.length === 0) return;
		const marked: Record<string, boolean> = {};
		for (const id of fresh) marked[id] = true;
		flashIds = marked;
		setTimeout(() => {
			flashIds = {};
		}, 1300);
	}

	// Refresh on server-pushed stream events (and after reconnect/resync).
	$effect(() => {
		if (phase !== 'dashboard') return;
		let active = true;
		async function refresh() {
			const [dataRes, epsRes] = await Promise.allSettled([
				api.overview.get(),
				api.endpoints.list()
			]);
			if (!active) return;
			if (dataRes.status === 'fulfilled') {
				flashNew(overview, dataRes.value);
				overview = dataRes.value;
				overviewError = null;
			} else {
				overviewError = errorMessage(dataRes.reason);
			}
			if (epsRes.status === 'fulfilled') endpoints = epsRes.value.data;
		}
		const stop = watchStream(
			['event.received', 'delivery.updated', 'config.updated'],
			() => {
				void refresh();
			},
			180
		);
		return () => {
			active = false;
			stop();
		};
	});

	let shownEvents = $derived(overview?.recent_events ?? []);

	function onEndpointCreated(endpoint: Endpoint, secret: string | null) {
		if (secret) {
			createdSecret = { endpoint, secret };
			secretOpen = true;
		} else {
			toasts.success(`Endpoint “${endpoint.name}” created.`);
		}
		void loadOverview(false);
	}

	function closeSecret() {
		secretOpen = false;
		createdSecret = null;
		toasts.success('Endpoint created.');
		void loadOverview(false);
	}

	let signals = $derived(overview?.signals ?? null);
	let queueNow = $derived(signals ? signals.queued + signals.retrying : 0);
	let oldestQueued = $derived.by(() => {
		if (!signals || signals.oldest_queued_age_ms <= 0) return null;
		const ms = signals.oldest_queued_age_ms;
		if (ms < 1000) return `${Math.round(ms)} ms`;
		if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
		if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min`;
		return `${Math.floor(ms / 3_600_000)} h`;
	});
	let queueSummary = $derived.by(() => {
		if (!signals || queueNow === 0) return 'No queued or retrying deliveries';
		if (oldestQueued) return `Oldest waiting ${oldestQueued}`;
		const parts: string[] = [];
		if (signals.queued > 0) parts.push(`${signals.queued} queued`);
		if (signals.retrying > 0) parts.push(`${signals.retrying} retrying`);
		return parts.join(' · ');
	});
	let needsAttention = $derived(overview?.needs_attention ?? []);
	let attentionDeliveryCount = $derived((signals?.dead_total ?? 0) + (signals?.retrying ?? 0));

	interface AttentionItem {
		key: string;
		tone: 'danger' | 'warning';
		icon: string;
		title: string;
		detail: string;
		href: string;
		linkLabel: string;
	}

	let attentionItems = $derived.by<AttentionItem[]>(() => {
		const items: AttentionItem[] = [];
		if (!signals) return items;

		if (signals.dead_total > 0) {
			items.push({
				key: 'dead',
				tone: 'danger',
				icon: 'dead-letters',
				title: `${formatNumber(signals.dead_total)} dead ${signals.dead_total === 1 ? 'letter' : 'letters'}`,
				detail: 'Failed permanently or ran out of retries. Inspect or retry them in Dead letters.',
				href: '/dead-letters',
				linkLabel: 'Open dead letters'
			});
		}
		if (signals.retrying > 0) {
			items.push({
				key: 'retrying',
				tone: 'warning',
				icon: 'refresh',
				title: `${formatNumber(signals.retrying)} ${signals.retrying === 1 ? 'delivery' : 'deliveries'} retrying`,
				detail: 'Automatic attempts are scheduled. Inspect the attempts in Deliveries.',
				href: '/deliveries?status=retrying',
				linkLabel: 'Open retrying deliveries'
			});
		}
		if (queueNow > 0 && oldestQueued && signals.oldest_queued_age_ms > 60_000) {
			items.push({
				key: 'queue',
				tone: 'warning',
				icon: 'clock',
				title: `Oldest queued delivery waiting ${oldestQueued}`,
				detail:
					'Deliveries have been waiting over a minute. Check Deliveries and destination health.',
				href: '/deliveries?status=queued',
				linkLabel: 'Open queued deliveries'
			});
		}

		const grouped = new Map<string, DeliverySummary[]>();
		for (const delivery of needsAttention) {
			if (delivery.status !== 'dead' && delivery.status !== 'retrying') continue;
			const rows = grouped.get(delivery.destination_id) ?? [];
			rows.push(delivery);
			grouped.set(delivery.destination_id, rows);
		}
		for (const [destinationId, rows] of grouped) {
			if (rows.length < 3) continue;
			const latest = rows[0];
			const count = rows.length >= 10 ? '10+' : String(rows.length);
			items.push({
				key: `destination-${destinationId}`,
				tone: rows.some((row) => row.status === 'dead') ? 'danger' : 'warning',
				icon: 'destinations',
				title: `${latest.destination_name}: ${count} recent failed ${rows.length === 1 ? 'delivery' : 'deliveries'}`,
				detail: `Last failure: ${failureText(latest.dead_reason, latest.last_error, latest.last_http_status, true)}`,
				href: `/deliveries?destination=${encodeURIComponent(destinationId)}`,
				linkLabel: `Open recent deliveries to ${latest.destination_name}`
			});
		}

		for (const endpoint of endpoints.filter((item) => item.paused).slice(0, 3)) {
			items.push({
				key: `paused-${endpoint.id}`,
				tone: 'warning',
				icon: 'pause',
				title: `${endpoint.name} is paused`,
				detail: 'Requests to its ingress URL get 503 and are not stored.',
				href: `/endpoints/${endpoint.id}`,
				linkLabel: `Open paused endpoint ${endpoint.name}`
			});
		}
		return items;
	});
</script>

{#snippet overviewLoadingBody(showTitle: boolean)}
	<div class="stack-lg" aria-busy="true">
		<p class="sr-only" role="status">Loading overview…</p>
		{#if showTitle}
			<div class="stack-sm">
				<Skeleton width="180px" height="30px" />
				<Skeleton width="320px" height="16px" />
			</div>
		{/if}
		<div class="panel">
			<div class="signal-strip">
				{#each Array.from({ length: 4 }) as _, i (i)}
					<div class="signal-cell">
						<Skeleton width="90px" height="12px" />
						<Skeleton width="70px" height="28px" />
						<Skeleton width="120px" height="12px" />
					</div>
				{/each}
			</div>
		</div>
		<div class="dash-grid">
			<div class="panel">
				<div class="panel-body stack">
					<Skeleton width="30%" height="18px" />
					{#each Array.from({ length: 5 }) as _, i (i)}
						<div class="skeleton-row">
							<Skeleton width="54px" height="20px" />
							<Skeleton width="48px" height="22px" />
							<Skeleton width="60%" height="16px" />
						</div>
					{/each}
				</div>
			</div>
			<div class="stack">
				<div class="panel">
					<div class="panel-body stack">
						<Skeleton width="42%" height="18px" />
						<Skeleton width="100%" height="150px" />
					</div>
				</div>
				<div class="panel">
					<div class="panel-body stack">
						<Skeleton width="46%" height="18px" />
						<Skeleton width="100%" height="150px" />
					</div>
				</div>
			</div>
		</div>
	</div>
{/snippet}

{#if phase === 'loading'}
	<div class="page">
		{@render overviewLoadingBody(true)}
	</div>
{:else if phase === 'error'}
	<div class="page">
		<div class="panel">
			<EmptyState icon="alert-circle" title="The server couldn't load this." centered>
				{bootError ?? 'Try again. If it keeps failing, check the PostHook server log.'}
				{#snippet actions()}
					<Button variant="primary" onclick={() => reloadTick++}>Try again</Button>
				{/snippet}
			</EmptyState>
		</div>
	</div>
{:else if phase === 'onboarding'}
	<div class="page">
		<Onboarding />
	</div>
{:else}
	<div class="page">
		<PageHeader title="Overview" description="What's happening now and what needs attention.">
			{#snippet meta()}
				{#if stream.status === 'reconnecting' || stream.status === 'offline'}
					<p class="small muted row">
						<span class="chip chip-warning">
							<Icon name="refresh" size={13} />
							{streamStatusLabel(stream.status)}
						</span>
					</p>
				{/if}
			{/snippet}
			{#snippet actions()}
				<Button variant="primary" onclick={() => (createOpen = true)}>
					<Icon name="plus" size={15} /> New endpoint
				</Button>
			{/snippet}
		</PageHeader>

		{#if overviewError && !overview}
			<Alert tone="danger" title="Couldn't load the overview">
				{overviewError}
				{#snippet actions()}
					<Button variant="secondary" size="sm" onclick={() => loadOverview(true)}>
						Try again
					</Button>
				{/snippet}
			</Alert>
		{:else if overview && signals}
			<section aria-label="Signals" class="signal-panel panel">
				<dl class="signal-strip">
					<div class="signal-cell">
						<dt class="eyebrow">Received · 24h</dt>
						<dd class="signal-value num">{formatNumber(signals.received_24h)}</dd>
						<dd class="signal-sub">Events stored in the last 24 hours</dd>
					</div>
					<div class="signal-cell">
						<dt class="eyebrow">Delivered · 24h</dt>
						<dd class="signal-value num">{formatNumber(signals.delivered_24h)}</dd>
						<dd class="signal-sub">Deliveries that returned 2xx</dd>
					</div>
					<div class="signal-cell">
						<dt class="eyebrow">Dead letters</dt>
						<dd class="signal-value num {signals.dead_total > 0 ? 'danger-text' : ''}">
							{formatNumber(signals.dead_total)}
						</dd>
						<dd class="signal-sub">
							{#if signals.dead_total > 0}
								<a href="/dead-letters">Review dead letters</a>
							{:else}
								Nothing waiting in Dead letters
							{/if}
						</dd>
					</div>
					<div class="signal-cell">
						<dt class="eyebrow">Queue now</dt>
						<dd class="signal-value num">{formatNumber(queueNow)}</dd>
						<dd class="signal-sub">{queueSummary}</dd>
					</div>
				</dl>
				<div class="signal-foot">
					{#if attentionItems.length === 0}
						<span class="small muted">No dead letters or failing destinations.</span>
					{:else}
						<span class="small row">
							<Icon name="alert" size={15} />
							{#if attentionDeliveryCount > 0}
								{formatNumber(attentionDeliveryCount)}
								{attentionDeliveryCount === 1 ? 'delivery needs' : 'deliveries need'} attention
							{:else}
								{attentionItems.length}
								{attentionItems.length === 1 ? 'item needs' : 'items need'} attention
							{/if}
						</span>
					{/if}
					<details class="how">
						<summary class="small">How these are counted</summary>
						<p class="small muted">
							Received counts events stored in the last 24 hours. Delivered counts deliveries whose
							last attempt returned 2xx in the last 24 hours. Dead letters is the current total.
							Queue now counts queued and retrying deliveries plus the age of the oldest waiting
							one.
						</p>
					</details>
				</div>
			</section>

			{#if attentionItems.length > 0}
				<section class="panel" aria-labelledby="attention-title">
					<div class="panel-head">
						<h2 id="attention-title">Needs attention</h2>
					</div>
					<ul class="attention-list">
						{#each attentionItems.slice(0, 4) as item (item.key)}
							<li class="attention-row">
								<span class="attention-icon tone-{item.tone}" aria-hidden="true">
									<Icon name={item.icon} size={16} />
								</span>
								<div class="attention-main stack-tight">
									<span class="strong small break">{item.title}</span>
									<span class="xs muted break">{item.detail}</span>
								</div>
								<a
									class="btn btn-secondary btn-sm attention-action"
									href={item.href}
									aria-label={item.linkLabel}
								>
									Open
								</a>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			<div class="dash-grid">
				<section class="panel live-panel" aria-labelledby="live-events-title">
					<div class="panel-head">
						<h2 id="live-events-title">Live events</h2>
					</div>
					{#if shownEvents.length === 0}
						<EmptyState icon="inbox" title="No events yet.">
							Send a request to an endpoint or open one to send a test event.
							{#snippet actions()}
								<a class="btn btn-secondary btn-sm" href="/endpoints">Open endpoints</a>
							{/snippet}
						</EmptyState>
					{:else}
						<ul class="live-list">
							{#each shownEvents.slice(0, 12) as ev (ev.id)}
								<li class="live-row {flashIds[ev.id] ? 'row-flash' : ''}">
									<span class="live-time mono num">
										{formatClock(ev.received_at_ms, prefs.timestampDisplay)}
									</span>
									<MethodBadge method={ev.method} />
									<div class="live-main">
										<a class="row-link mono break" href="/events/{ev.id}">{ev.path || '/'}</a>
										<span class="xs muted break">
											{ev.endpoint_name}
											{#if ev.delivery_count > 0}
												· {ev.delivery_count}
												{ev.delivery_count === 1
													? 'delivery'
													: 'deliveries'}{#if ev.dead_count > 0}, {ev.dead_count} dead{/if}
											{:else}
												· No routes matched
											{/if}
										</span>
									</div>
									<TimeText ms={ev.received_at_ms} fallback="" class="xs muted hide-compact" />
								</li>
							{/each}
						</ul>
					{/if}
					<div class="panel-foot">
						<a class="small" href="/endpoints">View all endpoints</a>
					</div>
				</section>

				<div class="stack">
					<ReceivedChart series={overview.series} />
					<OutcomeChart series={overview.series} />

					<section class="panel" aria-labelledby="retries-title">
						<div class="panel-head">
							<h2 id="retries-title">Next retries</h2>
							<a class="small" href="/deliveries?status=retrying">Retrying deliveries</a>
						</div>
						{#if overview.next_retries.length === 0}
							<p class="panel-body small muted">No retries scheduled.</p>
						{:else}
							<ul class="retry-list">
								{#each overview.next_retries.slice(0, 5) as d (d.id)}
									<li class="retry-row">
										<div class="grow stack-tight">
											<a class="row-link small" href="/deliveries/{d.id}">{d.destination_name}</a>
											<a class="xs mono muted break" href="/events/{d.event_id}">
												{d.event.method}
												{d.event.path || '/'}
											</a>
										</div>
										<div class="retry-time">
											<span class="mono xs">
												{formatRelative(d.next_attempt_at_ms ?? Date.now())}
											</span>
											{#if d.next_attempt_at_ms}
												<TimeText ms={d.next_attempt_at_ms} mode="clock" class="xs muted" />
											{/if}
										</div>
									</li>
								{/each}
							</ul>
						{/if}
					</section>

					{#if overview.busiest_endpoints.length > 0}
						<section class="panel" aria-labelledby="busiest-title">
							<div class="panel-head">
								<h2 id="busiest-title">Busiest endpoints · 24 h</h2>
							</div>
							<ul class="retry-list">
								{#each overview.busiest_endpoints.slice(0, 5) as ep (ep.id)}
									<li class="retry-row">
										<div class="grow stack-tight">
											<a class="row-link small" href="/endpoints/{ep.id}">{ep.name}</a>
											<span class="xs mono muted break">/{ep.slug}</span>
										</div>
										<span class="small mono num nowrap">
											{formatNumber(ep.event_count)}
											{ep.event_count === 1 ? 'event' : 'events'}
										</span>
									</li>
								{/each}
							</ul>
						</section>
					{/if}
				</div>
			</div>
		{:else}
			{@render overviewLoadingBody(false)}
		{/if}
	</div>

	<CreateEndpointDialog
		bind:open={createOpen}
		onclose={() => (createOpen = false)}
		oncreated={onEndpointCreated}
	/>
	{#if createdSecret}
		<SecretDialog
			bind:open={secretOpen}
			title="Endpoint created"
			valueLabel="Signing secret"
			value={createdSecret.secret}
			warning="Copy this signing secret now. It won't be shown again."
			onclose={closeSecret}
		>
			<div class="field">
				<span class="field-label">Ingress URL · {createdSecret.endpoint.name}</span>
				<div class="url-row">
					<UrlText value={createdSecret.endpoint.ingress_url} />
					<CopyButton value={createdSecret.endpoint.ingress_url} label="Copy ingress URL" />
				</div>
			</div>
		</SecretDialog>
	{/if}
{/if}

<style>
	.signal-panel {
		overflow: hidden;
	}

	.signal-strip {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	@media (min-width: 900px) {
		.signal-strip {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	.signal-cell {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: var(--space-4);
		border-bottom: 1px solid var(--color-hairline);
		border-inline-end: 1px solid var(--color-hairline);
		min-width: 0;
	}

	.signal-cell:nth-child(2n) {
		border-inline-end: 0;
	}

	@media (min-width: 900px) {
		.signal-cell {
			border-bottom: 0;
		}

		.signal-cell:nth-child(2n) {
			border-inline-end: 1px solid var(--color-hairline);
		}

		.signal-cell:nth-child(4) {
			border-inline-end: 0;
		}
	}

	.signal-value {
		font-size: 32px;
		line-height: 1.1;
		font-weight: var(--weight-semibold);
		color: var(--color-ink);
	}

	.danger-text {
		color: var(--color-danger);
	}

	.signal-sub {
		font-size: var(--text-sm);
		color: var(--color-ink-soft);
	}

	.signal-foot {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--color-hairline);
		background: var(--color-canvas);
	}

	.how {
		min-width: 0;
	}

	.how summary {
		cursor: pointer;
		color: var(--color-ink-soft);
	}

	@media (pointer: coarse) {
		.how summary {
			padding-block: var(--space-3);
		}
	}

	.how p {
		margin-top: var(--space-2);
		max-width: var(--layout-measure);
	}

	.attention-list,
	.live-list,
	.retry-list {
		display: flex;
		flex-direction: column;
	}

	.attention-row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--color-hairline);
	}

	.attention-row:last-child {
		border-bottom: 0;
	}

	.attention-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border-radius: var(--radius-control);
		flex: 0 0 auto;
	}

	.attention-icon.tone-danger {
		background: var(--color-danger-soft);
		color: var(--color-danger);
	}

	.attention-icon.tone-warning {
		background: var(--color-warning-soft);
		color: var(--color-warning);
	}

	.attention-main {
		min-width: 0;
	}

	@media (max-width: 639px) {
		.attention-row {
			grid-template-columns: auto minmax(0, 1fr);
			align-items: center;
			gap: var(--space-2) var(--space-3);
		}

		.attention-main {
			grid-column: 1 / -1;
			grid-row: 2;
		}

		.attention-action {
			grid-column: 2;
			grid-row: 1;
			justify-self: end;
		}
	}

	.dash-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-5);
		align-items: start;
	}

	@media (min-width: 1024px) {
		.dash-grid {
			grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
		}
	}

	.live-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--row-height);
		padding: var(--space-2) var(--space-4);
		border-bottom: 1px solid var(--color-hairline);
		min-width: 0;
	}

	.live-row:last-child {
		border-bottom: 0;
	}

	.live-time {
		font-size: var(--text-mono-xs);
		color: var(--color-ink-soft);
		flex: 0 0 auto;
	}

	.live-main {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
		flex: 1 1 auto;
	}

	.retry-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--color-hairline);
		min-width: 0;
	}

	.retry-row:last-child {
		border-bottom: 0;
	}

	.retry-time {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0;
		text-align: right;
	}

	:global(.row-flash) {
		animation: row-flash 1.2s var(--ease-out);
	}

	@keyframes row-flash {
		from {
			background-color: var(--color-accent-soft);
		}
		to {
			background-color: transparent;
		}
	}
</style>
