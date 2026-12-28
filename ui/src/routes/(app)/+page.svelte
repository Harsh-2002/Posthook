<script lang="ts">
	import { api, errorMessage } from '#lib/api/client.ts';
	import { formatClock, formatNumber, formatRelative, hostOf, pluralize } from '#lib/format.ts';
	import { prefs } from '#lib/stores/prefs.svelte.ts';
	import { stream, streamStatusLabel, watchStream } from '#lib/stores/stream.svelte.ts';
	import { toasts } from '#lib/stores/toasts.svelte.ts';
	import type { Endpoint, Overview, Settings } from '#lib/types.ts';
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
	import StatusChip from '#lib/components/StatusChip.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';
	import UrlText from '#lib/components/UrlText.svelte';

	setTitle('Overview');

	let phase = $state<'loading' | 'error' | 'onboarding' | 'dashboard'>('loading');
	let bootError = $state<string | null>(null);
	let settings = $state.raw<Settings | null>(null);
	let overview = $state.raw<Overview | null>(null);
	let latest = $state.raw<Overview | null>(null);
	let overviewError = $state<string | null>(null);
	let livePaused = $state(false);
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
			latest = data;
			overviewError = null;
		} catch (err) {
			overviewError = errorMessage(err);
		}
	}

	async function boot() {
		phase = 'loading';
		bootError = null;
		try {
			const [eps, setRes] = await Promise.all([api.endpoints.list(), api.settings.get()]);
			if (!mounted) return;
			settings = setRes;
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
			try {
				const data = await api.overview.get();
				if (!active) return;
				latest = data;
				overviewError = null;
				if (!livePaused) {
					flashNew(overview, data);
					overview = data;
				}
			} catch (err) {
				if (active) overviewError = errorMessage(err);
			}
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
	let pendingEvents = $derived.by(() => {
		if (!livePaused || !latest || !overview) return 0;
		const known = new Set(overview.recent_events.map((e) => e.id));
		return latest.recent_events.filter((e) => !known.has(e.id)).length;
	});

	function resumeLive() {
		livePaused = false;
		if (latest && overview) {
			flashNew(overview, latest);
			overview = latest;
		}
	}

	function toggleLive() {
		if (livePaused) resumeLive();
		else livePaused = true;
	}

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
	let needsAttention = $derived(overview?.needs_attention ?? []);
</script>

{#if phase === 'loading'}
	<div class="page">
		<div class="stack-lg" aria-busy="true">
			<p class="sr-only" role="status">Loading overview…</p>
			<Skeleton width="160px" height="30px" />
			<div class="signal-strip">
				{#each Array.from({ length: 4 }) as _, i (i)}
					<div class="signal-cell">
						<Skeleton width="90px" height="12px" />
						<Skeleton width="70px" height="28px" />
						<Skeleton width="120px" height="12px" />
					</div>
				{/each}
			</div>
			<div class="dash-grid">
				<Skeleton width="100%" height="360px" radius="8px" />
				<div class="stack">
					<Skeleton width="100%" height="220px" radius="8px" />
					<Skeleton width="100%" height="220px" radius="8px" />
				</div>
			</div>
		</div>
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
		<Onboarding {settings} />
	</div>
{:else}
	<div class="page">
		<PageHeader title="Overview" description="What's happening now and what needs attention.">
			{#snippet meta()}
				<p class="small muted row">
					{#if livePaused}
						<span class="chip chip-warning"><Icon name="pause" size={13} /> Paused</span>
					{:else if stream.status === 'reconnecting' || stream.status === 'offline'}
						<span class="chip chip-warning">
							<Icon name="refresh" size={13} />
							{streamStatusLabel(stream.status)}
						</span>
					{:else}
						<span class="dot" class:off={stream.status !== 'live'}></span>
						{stream.status === 'live' ? 'Live' : streamStatusLabel(stream.status)} · updated
						{#if stream.lastEventAt}
							<span class="mono">{formatClock(stream.lastEventAt, prefs.timestampDisplay)}</span>
						{:else}
							<span>just now</span>
						{/if}
					{/if}
				</p>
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
			<section aria-label="Signals">
				<dl class="signal-strip panel">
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
						<dd class="signal-value num" class:danger-text={signals.dead_total > 0}>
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
						<dd class="signal-sub">
							{#if oldestQueued}
								Oldest waiting {oldestQueued}
							{:else}
								No queued or retrying deliveries
							{/if}
						</dd>
					</div>
					<div class="signal-foot">
						{#if needsAttention.length === 0}
							<span class="small muted">No dead letters or failing destinations.</span>
						{:else}
							<span class="small row">
								<Icon name="alert" size={15} />
								{pluralize(needsAttention.length, 'delivery', 'deliveries')} need attention
							</span>
						{/if}
						<details class="how">
							<summary class="small">How these are counted</summary>
							<p class="small muted">
								Received counts events stored in the last 24 hours. Delivered counts deliveries
								whose last attempt returned 2xx in the last 24 hours. Dead letters is the current
								total. Queue now counts queued and retrying deliveries plus the age of the oldest
								waiting one.
							</p>
						</details>
					</div>
				</dl>
			</section>

			{#if needsAttention.length > 0}
				<section class="panel" aria-labelledby="attention-title">
					<div class="panel-head">
						<h2 id="attention-title">Needs attention</h2>
						<a class="small" href="/deliveries?status=retrying">Open deliveries</a>
					</div>
					<ul class="attention-list">
						{#each needsAttention.slice(0, 6) as d (d.id)}
							<li class="attention-row">
								<StatusChip
									status={d.status}
									used={d.automatic_attempts_used}
									max={d.max_attempts}
								/>
								<div class="attention-main stack-tight">
									<a class="row-link small break" href="/deliveries/{d.id}">
										<span class="mono">{d.event.method}</span>
										{d.event.path || '/'} → {d.destination_name}
									</a>
									<span class="xs muted break">
										{d.dead_reason ?? d.last_error ?? hostOf(d.destination_url)}
										{#if d.next_attempt_at_ms && d.status === 'retrying'}
											· Next retry <TimeText ms={d.next_attempt_at_ms} />
										{/if}
									</span>
								</div>
								<a class="btn btn-secondary btn-sm attention-action" href="/deliveries/{d.id}">
									Inspect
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
						<div class="row">
							{#if livePaused && pendingEvents > 0}
								<span class="small mono num">{pendingEvents} new</span>
							{/if}
							<button
								type="button"
								class="btn btn-secondary btn-sm"
								aria-pressed={!livePaused}
								aria-label="Live updates"
								onclick={toggleLive}
							>
								<span class="dot" class:off={livePaused}></span>
								{livePaused ? 'Paused' : 'Live'}
							</button>
							{#if livePaused}
								<Button variant="primary" size="sm" onclick={resumeLive}>
									Resume · {pendingEvents} new
								</Button>
							{/if}
						</div>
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
								<li class="live-row" class:row-flash={flashIds[ev.id]}>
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
					<div class="panel-foot spread">
						<a class="small" href="/endpoints">View all endpoints</a>
						{#if livePaused}
							<span class="xs muted">Live updates paused</span>
						{/if}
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
											<span class="xs mono muted break">/in/{ep.slug}</span>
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
			<div class="panel" aria-busy="true">
				<div class="panel-body stack">
					<Skeleton width="40%" height="18px" />
					<Skeleton width="100%" height="160px" />
				</div>
			</div>
		{/if}
	</div>

	<CreateEndpointDialog
		bind:open={createOpen}
		{settings}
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
	.signal-strip {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		overflow: hidden;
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
		grid-column: 1 / -1;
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

	.dot {
		background: var(--color-accent);
	}

	.dot.off {
		background: var(--color-ink-soft);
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
