<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, errorMessage } from '#lib/api/client.ts';
	import { formatClock, hostOf } from '#lib/format.ts';
	import { prefs } from '#lib/stores/prefs.svelte.ts';
	import {
		stream,
		streamStatusLabel,
		watchStream,
		type StreamEvent
	} from '#lib/stores/stream.svelte.ts';
	import type { DeliverySummary, Destination, Endpoint } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import MethodBadge from '#lib/components/MethodBadge.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('Deliveries');

	const initial = page.url.searchParams;
	let status = $state(initial.get('status') ?? '');
	let endpointId = $state(initial.get('endpoint') ?? '');
	let destinationId = $state(initial.get('destination') ?? '');

	let endpoints = $state.raw<Endpoint[]>([]);
	let destinations = $state.raw<Destination[]>([]);
	let deliveries = $state.raw<DeliverySummary[]>([]);
	let nextCursor = $state<string | null>(null);
	let loading = $state(true);
	let loadedOnce = $state(false);
	let error = $state<string | null>(null);
	let loadMoreBusy = $state(false);
	let loadMoreError = $state<string | null>(null);
	let firstUrlRun = true;
	let gen = 0;
	let mounted = true;

	let filtersActive = $derived(Boolean(status || endpointId || destinationId));

	function queryParams() {
		return {
			status: status || undefined,
			endpoint_id: endpointId || undefined,
			destination_id: destinationId || undefined,
			limit: 50
		};
	}

	async function loadFirst(showSkeleton: boolean) {
		const myGen = ++gen;
		if (showSkeleton) {
			loading = true;
			error = null;
			loadMoreError = null;
		}
		try {
			const res = await api.deliveries.list(queryParams());
			if (myGen !== gen) return;
			deliveries = res.data;
			nextCursor = res.next_cursor;
			error = null;
			loadedOnce = true;
		} catch (err) {
			if (myGen !== gen) return;
			if (showSkeleton || !loadedOnce) error = errorMessage(err);
		} finally {
			if (myGen === gen) loading = false;
		}
	}

	async function loadMore() {
		if (loadMoreBusy || !nextCursor) return;
		loadMoreBusy = true;
		loadMoreError = null;
		try {
			const res = await api.deliveries.list({ ...queryParams(), cursor: nextCursor });
			const seen = new Set(deliveries.map((d) => d.id));
			deliveries = [...deliveries, ...res.data.filter((d) => !seen.has(d.id))];
			nextCursor = res.next_cursor;
		} catch (err) {
			loadMoreError = errorMessage(err);
		} finally {
			loadMoreBusy = false;
		}
	}

	$effect(() => {
		mounted = true;
		const s = status;
		const ep = endpointId;
		const dst = destinationId;
		void s;
		void ep;
		void dst;
		// Load filter option lists once.
		if (endpoints.length === 0 && destinations.length === 0) {
			void Promise.all([api.endpoints.list(), api.destinations.list()])
				.then(([eps, dsts]) => {
					if (!mounted) return;
					endpoints = eps.data;
					destinations = dsts.data;
				})
				.catch(() => {});
		}
		void loadFirst(true);
		async function onStream(evt: StreamEvent) {
			if (!mounted) return;
			if (evt.type === 'ready' || evt.type === 'resync') {
				if (nextCursor === null) await loadFirst(false);
				return;
			}
			try {
				const res = await api.deliveries.list(queryParams());
				// Skip replacing rows while the user is paginating deeper than page one.
				if (!mounted) return;
				if (nextCursor === null) deliveries = res.data;
			} catch {
				// Keep current rows; a reconnect resync retries.
			}
		}
		const stop = watchStream(
			['event.received', 'delivery.updated', 'config.updated'],
			(evt: StreamEvent) => {
				void onStream(evt);
			},
			140
		);
		return () => {
			mounted = false;
			stop();
		};
	});

	$effect(() => {
		const s = status;
		const ep = endpointId;
		const dst = destinationId;
		if (firstUrlRun) {
			firstUrlRun = false;
			return;
		}
		const url = new URL(page.url.href);
		for (const key of ['status', 'endpoint', 'destination']) url.searchParams.delete(key);
		if (s) url.searchParams.set('status', s);
		if (ep) url.searchParams.set('endpoint', ep);
		if (dst) url.searchParams.set('destination', dst);
		const target = url.pathname + url.search;
		if (target !== page.url.pathname + page.url.search) {
			void goto(target, { replace: true, reset: false });
		}
	});

	function clearFilters() {
		status = '';
		endpointId = '';
		destinationId = '';
	}
</script>

<div class="page">
	<PageHeader title="Deliveries" description="Every outbound delivery and its retries.">
		{#snippet meta()}
			<p class="small muted row">
				{#if stream.status === 'reconnecting' || stream.status === 'offline'}
					<span class="chip chip-warning">
						<Icon name="refresh" size={13} />
						{streamStatusLabel(stream.status)}
					</span>
				{:else if stream.lastEventAt}
					<span class="dot" class:off={stream.status !== 'live'}></span>
					{stream.status === 'live' ? 'Live' : streamStatusLabel(stream.status)} · updated {formatClock(
						stream.lastEventAt,
						prefs.timestampDisplay
					)}
				{:else}
					<span class="dot" class:off={stream.status !== 'live'}></span>
					{streamStatusLabel(stream.status)}
				{/if}
			</p>
		{/snippet}
	</PageHeader>

	<div class="stack-sm">
		<div class="filter-bar">
			<div class="field">
				<label class="field-label" for="del-status">Status</label>
				<select id="del-status" class="select" bind:value={status}>
					<option value="">All statuses</option>
					<option value="queued">Queued</option>
					<option value="attempting">Attempting</option>
					<option value="retrying">Retrying</option>
					<option value="delivered">Delivered</option>
					<option value="dead">Dead</option>
				</select>
			</div>
			<div class="field">
				<label class="field-label" for="del-endpoint">Endpoint</label>
				<select id="del-endpoint" class="select" bind:value={endpointId}>
					<option value="">All endpoints</option>
					{#each endpoints as ep (ep.id)}
						<option value={ep.id}>{ep.name}</option>
					{/each}
				</select>
			</div>
			<div class="field">
				<label class="field-label" for="del-destination">Destination</label>
				<select id="del-destination" class="select" bind:value={destinationId}>
					<option value="">All destinations</option>
					{#each destinations as d (d.id)}
						<option value={d.id}>{d.name}</option>
					{/each}
				</select>
			</div>
			{#if filtersActive}
				<button type="button" class="btn btn-ghost clear-btn" onclick={clearFilters}>
					Clear filters
				</button>
			{/if}
		</div>

		<p class="small muted" role="status" aria-live="polite">
			{#if loading && deliveries.length === 0}
				Loading deliveries…
			{:else if deliveries.length === 0}
				No deliveries
			{:else}
				Showing {deliveries.length}{nextCursor ? '+' : ''}
				{deliveries.length === 1 && !nextCursor ? 'delivery' : 'deliveries'}
			{/if}
		</p>
	</div>

	{#if error && deliveries.length === 0}
		<Alert tone="danger" title="Couldn't load deliveries">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => loadFirst(true)}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if loading && deliveries.length === 0}
		<div class="panel" aria-busy="true">
			<p class="sr-only" role="status">Loading deliveries…</p>
			{#each Array.from({ length: 8 }) as _, i (i)}
				<div class="skeleton-row">
					<Skeleton width="96px" height="22px" />
					<Skeleton width="60px" height="22px" />
					<Skeleton width="30%" height="14px" />
					<Skeleton width="90px" height="14px" />
					<Skeleton width="80px" height="14px" />
				</div>
			{/each}
		</div>
	{:else if deliveries.length === 0}
		<div class="panel">
			{#if filtersActive}
				<EmptyState icon="search" title="No deliveries match these filters.">
					Try another status, endpoint, or destination.
					{#snippet actions()}
						<Button variant="secondary" onclick={clearFilters}>Clear filters</Button>
					{/snippet}
				</EmptyState>
			{:else}
				<EmptyState icon="deliveries" title="No deliveries yet">
					Deliveries appear once an event matches an enabled route.
					{#snippet actions()}
						<a class="btn btn-secondary" href="/endpoints">View endpoints</a>
					{/snippet}
				</EmptyState>
			{/if}
		</div>
	{:else}
		<div class="table-wrap hide-until-wide">
			<table class="data">
				<caption class="sr-only">Deliveries, newest activity first</caption>
				<thead>
					<tr>
						<th scope="col">Status</th>
						<th scope="col">Event</th>
						<th scope="col">Destination</th>
						<th scope="col">Attempts</th>
						<th scope="col">Next / last activity</th>
						<th scope="col"><span class="sr-only">Open</span></th>
					</tr>
				</thead>
				<tbody>
					{#each deliveries as d (d.id)}
						<tr>
							<td>
								<StatusChip
									status={d.status}
									used={d.automatic_attempts_used}
									max={d.max_attempts}
								/>
								{#if d.status === 'dead' && (d.dead_reason || d.last_error)}
									<div class="xs danger break reason-cell">{d.dead_reason ?? d.last_error}</div>
								{/if}
							</td>
							<td>
								<div class="row-nowrap">
									<MethodBadge method={d.event.method} />
									<a class="row-link mono small break grow" href="/events/{d.event_id}">
										{d.event.path || '/'}
									</a>
								</div>
								<div class="xs muted break">{d.event.endpoint_slug}</div>
							</td>
							<td>
								<a class="row-link" href="/deliveries/{d.id}">{d.destination_name}</a>
								<div class="xs muted break">{hostOf(d.destination_url)}</div>
							</td>
							<td class="mono num small">{d.attempts_total} of {d.max_attempts}</td>
							<td class="small">
								{#if d.next_attempt_at_ms && (d.status === 'retrying' || d.status === 'queued')}
									<span class="mono xs">
										Next <TimeText ms={d.next_attempt_at_ms} mode="clock" />
									</span>
									<div class="xs muted"><TimeText ms={d.next_attempt_at_ms} /></div>
								{:else}
									<TimeText ms={d.updated_at_ms} />
									<div class="xs muted">Created <TimeText ms={d.created_at_ms} /></div>
								{/if}
							</td>
							<td class="cell-actions">
								<a
									class="btn btn-ghost btn-sm"
									href="/deliveries/{d.id}"
									aria-label="Open delivery {d.id} to {d.destination_name}"
								>
									Open <Icon name="chevron-right" size={16} />
								</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<ul class="mobile-cards show-until-wide">
			{#each deliveries as d (d.id)}
				<li class="mobile-card">
					<div class="spread">
						<a class="row-link strong" href="/deliveries/{d.id}">{d.destination_name}</a>
						<StatusChip status={d.status} used={d.automatic_attempts_used} max={d.max_attempts} />
					</div>
					<div class="row">
						<MethodBadge method={d.event.method} />
						<a class="mono small break grow" href="/events/{d.event_id}">{d.event.path || '/'}</a>
					</div>
					<p class="xs muted">
						{d.event.endpoint_slug} · attempt {d.attempts_total} of {d.max_attempts}
						{#if d.next_attempt_at_ms && (d.status === 'retrying' || d.status === 'queued')}
							· next retry <TimeText ms={d.next_attempt_at_ms} />
						{:else}
							· <TimeText ms={d.updated_at_ms} />
						{/if}
					</p>
					{#if d.status === 'dead' && (d.dead_reason || d.last_error)}
						<p class="xs danger break">{d.dead_reason ?? d.last_error}</p>
					{/if}
					<div class="row">
						<a class="btn btn-secondary btn-sm" href="/deliveries/{d.id}">
							Open delivery <Icon name="chevron-right" size={16} />
						</a>
					</div>
				</li>
			{/each}
		</ul>

		{#if loadMoreError}
			<Alert tone="danger">Couldn't load more deliveries. {loadMoreError}</Alert>
		{/if}
		{#if nextCursor}
			<div class="load-more">
				<Button variant="secondary" busy={loadMoreBusy} busyLabel="Loading…" onclick={loadMore}>
					Load more deliveries
				</Button>
			</div>
		{/if}
	{/if}
</div>

<style>
	.reason-cell {
		margin-top: var(--space-half);
		max-width: 220px;
	}

	.danger {
		color: var(--color-danger);
	}

	.load-more {
		display: flex;
		justify-content: center;
		padding: var(--space-2) 0;
	}
</style>
