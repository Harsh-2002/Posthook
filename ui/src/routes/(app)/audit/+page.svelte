<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, errorMessage } from '#lib/api/client.ts';
	import {
		EVENT_TIME_RANGES,
		datetimeLocalToMs,
		parseTimeRange,
		rangeBounds,
		type EventTimeRange
	} from '#lib/timeRange.ts';
	import { watchStream } from '#lib/stores/stream.svelte.ts';
	import type { AuditEntry } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('Audit log');

	const initial = page.url.searchParams;
	let actionInput = $state(initial.get('action') ?? '');
	let actionDebounced = $state(initial.get('action') ?? '');
	let actorType = $state(initial.get('actor_type') ?? '');
	let timeRange = $state<EventTimeRange>(parseTimeRange(initial.get('range')));
	let fromLocal = $state(initial.get('from') ?? '');
	let toLocal = $state(initial.get('to') ?? '');

	let entries = $state.raw<AuditEntry[]>([]);
	let nextCursor = $state<string | null>(null);
	let loading = $state(true);
	let loadedOnce = $state(false);
	let error = $state<string | null>(null);
	let loadMoreBusy = $state(false);
	let loadMoreError = $state<string | null>(null);
	let mounted = true;
	let gen = 0;
	let firstUrlRun = true;

	let filtersActive = $derived(Boolean(actionDebounced || actorType || timeRange));

	$effect(() => {
		const raw = actionInput;
		const timer = setTimeout(() => {
			actionDebounced = raw.trim();
		}, 250);
		return () => clearTimeout(timer);
	});

	function timeBounds(): { from_ms?: number; to_ms?: number } {
		if (timeRange === 'custom') {
			return { from_ms: datetimeLocalToMs(fromLocal), to_ms: datetimeLocalToMs(toLocal) };
		}
		return rangeBounds(timeRange);
	}

	function queryParams() {
		const bounds = timeBounds();
		return {
			action: actionDebounced || undefined,
			actor_type: actorType || undefined,
			from_ms: bounds.from_ms,
			to_ms: bounds.to_ms,
			limit: 50
		};
	}

	async function loadFirst(showSkeleton: boolean) {
		const myGen = ++gen;
		if (showSkeleton) loading = true;
		if (showSkeleton) error = null;
		loadMoreError = null;
		try {
			const res = await api.audit.list(queryParams());
			if (myGen !== gen) return;
			entries = res.data;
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
			const res = await api.audit.list({ ...queryParams(), cursor: nextCursor });
			const seen = new Set(entries.map((e) => e.id));
			entries = [...entries, ...res.data.filter((e) => !seen.has(e.id))];
			nextCursor = res.next_cursor;
		} catch (err) {
			loadMoreError = errorMessage(err);
		} finally {
			loadMoreBusy = false;
		}
	}

	$effect(() => {
		const a = actionDebounced;
		const actor = actorType;
		const range = timeRange;
		const from = fromLocal;
		const to = toLocal;
		void a;
		void actor;
		void range;
		void from;
		void to;
		void loadFirst(true);
	});

	$effect(() => {
		mounted = true;
		const stop = watchStream(
			['config.updated'],
			() => {
				if (mounted && nextCursor === null) void loadFirst(false);
			},
			150
		);
		return () => {
			mounted = false;
			stop();
		};
	});

	$effect(() => {
		const a = actionDebounced;
		const actor = actorType;
		const range = timeRange;
		const from = fromLocal;
		const to = toLocal;
		void page.url.pathname;
		if (firstUrlRun) {
			firstUrlRun = false;
			return;
		}
		const url = new URL(page.url.href);
		for (const key of ['action', 'actor_type', 'range', 'from', 'to']) {
			url.searchParams.delete(key);
		}
		if (a) url.searchParams.set('action', a);
		if (actor) url.searchParams.set('actor_type', actor);
		if (range) url.searchParams.set('range', range);
		if (range === 'custom') {
			if (from) url.searchParams.set('from', from);
			if (to) url.searchParams.set('to', to);
		}
		const target = url.pathname + url.search;
		if (target !== window.location.pathname + window.location.search) {
			void goto(target, { replace: true, reset: false });
		}
	});

	function clearFilters() {
		actionInput = '';
		actionDebounced = '';
		actorType = '';
		timeRange = '';
		fromLocal = '';
		toLocal = '';
	}

	function actorLabel(entry: AuditEntry): string {
		const kind =
			entry.actor_type === 'owner'
				? 'Owner'
				: entry.actor_type === 'api_key'
					? 'API key'
					: 'Public';
		return entry.actor_id ? `${kind} · ${entry.actor_id}` : kind;
	}

	function resourceHref(entry: AuditEntry): string | null {
		if (!entry.resource_id) return null;
		if (entry.resource_type === 'endpoint') return `/endpoints/${entry.resource_id}`;
		if (entry.resource_type === 'destination') return `/destinations/${entry.resource_id}`;
		if (entry.resource_type === 'event') return `/events/${entry.resource_id}`;
		if (entry.resource_type === 'delivery') return `/deliveries/${entry.resource_id}`;
		return null;
	}

	function resourceLabel(entry: AuditEntry): string {
		if (entry.resource_type && entry.resource_id)
			return `${entry.resource_type} · ${entry.resource_id}`;
		if (entry.resource_type) return entry.resource_type;
		if (entry.resource_id) return entry.resource_id;
		return '—';
	}

	function hasDetails(entry: AuditEntry): boolean {
		const meta = entry.metadata_json?.trim() ?? '';
		return meta.length > 0 && meta !== '{}' && meta !== 'null';
	}
</script>

<div class="page">
	<PageHeader
		title="Audit log"
		description="Operator actions recorded on this instance, newest first."
	/>

	<div class="stack-sm">
		<div class="filter-bar">
			<div class="field field-compact">
				<label class="field-label" for="audit-action">Action</label>
				<input
					id="audit-action"
					class="input"
					type="text"
					placeholder="e.g. endpoint.delete"
					autocomplete="off"
					spellcheck="false"
					bind:value={actionInput}
				/>
			</div>
			<div class="field field-select">
				<label class="field-label" for="audit-actor">Actor</label>
				<select id="audit-actor" class="select" bind:value={actorType}>
					<option value="">Any actor</option>
					<option value="owner">Owner</option>
					<option value="api_key">API key</option>
					<option value="public">Public</option>
				</select>
			</div>
			<div class="field field-select">
				<label class="field-label" for="audit-range">Time range</label>
				<select id="audit-range" class="select" bind:value={timeRange}>
					{#each EVENT_TIME_RANGES as option (option.value)}
						<option value={option.value}>{option.label}</option>
					{/each}
				</select>
			</div>
			{#if timeRange === 'custom'}
				<div class="field field-time">
					<label class="field-label" for="audit-from">From</label>
					<input id="audit-from" class="input" type="datetime-local" bind:value={fromLocal} />
				</div>
				<div class="field field-time">
					<label class="field-label" for="audit-to">To</label>
					<input id="audit-to" class="input" type="datetime-local" bind:value={toLocal} />
				</div>
			{/if}
			{#if filtersActive}
				<button type="button" class="btn btn-ghost clear-btn" onclick={clearFilters}>
					Clear filters
				</button>
			{/if}
		</div>

		<p class="small muted" role="status" aria-live="polite">
			{#if loading && entries.length === 0}
				Loading audit entries…
			{:else if entries.length === 0}
				No audit entries
			{:else}
				Showing {entries.length}{nextCursor ? '+' : ''}
				{entries.length === 1 && !nextCursor ? 'entry' : 'entries'}
			{/if}
		</p>
	</div>

	{#if error && entries.length === 0}
		<Alert tone="danger" title="Couldn't load the audit log">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => loadFirst(true)}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if loading && entries.length === 0}
		<div class="panel" aria-busy="true">
			<p class="sr-only" role="status">Loading audit entries…</p>
			{#each Array.from({ length: 8 }) as _, i (i)}
				<div class="skeleton-row">
					<Skeleton width="120px" height="14px" />
					<Skeleton width="90px" height="20px" />
					<Skeleton width="30%" height="14px" />
					<Skeleton width="100px" height="14px" />
				</div>
			{/each}
		</div>
	{:else if entries.length === 0}
		<div class="panel">
			{#if filtersActive}
				<EmptyState icon="search" title="No audit entries match these filters.">
					Try another action, actor, or time range.
					{#snippet actions()}
						<Button variant="secondary" onclick={clearFilters}>Clear filters</Button>
					{/snippet}
				</EmptyState>
			{:else}
				<EmptyState icon="clock" title="No audit entries yet">
					Sign-ins, configuration changes, replays, and deletes are recorded here.
				</EmptyState>
			{/if}
		</div>
	{:else}
		{#if error}
			<Alert tone="danger" title="Couldn't refresh the audit log">
				{error}
				{#snippet actions()}
					<Button variant="secondary" size="sm" onclick={() => loadFirst(false)}>Try again</Button>
				{/snippet}
			</Alert>
		{/if}

		<div class="table-wrap hide-until-wide">
			<table class="data">
				<caption class="sr-only">Audit log entries, newest first</caption>
				<thead>
					<tr>
						<th scope="col">Time</th>
						<th scope="col">Actor</th>
						<th scope="col">Action</th>
						<th scope="col">Resource</th>
						<th scope="col">Details</th>
					</tr>
				</thead>
				<tbody>
					{#each entries as entry (entry.id)}
						<tr>
							<td class="small nowrap"><TimeText ms={entry.at_ms} mode="absolute" zone /></td>
							<td class="small break">{actorLabel(entry)}</td>
							<td><span class="chip chip-neutral chip-status mono">{entry.action}</span></td>
							<td class="small break">
								{#if resourceHref(entry) && entry.resource_id}
									<a class="row-link mono" href={resourceHref(entry)}>{resourceLabel(entry)}</a>
								{:else}
									<span class="muted">{resourceLabel(entry)}</span>
								{/if}
							</td>
							<td class="small break">
								{#if hasDetails(entry)}
									<code class="xs mono">{entry.metadata_json}</code>
								{:else}
									<span class="muted">—</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<ul class="mobile-cards show-until-wide">
			{#each entries as entry (entry.id)}
				<li class="mobile-card">
					<div class="spread">
						<span class="chip chip-neutral chip-status mono">{entry.action}</span>
						<span class="xs muted"><TimeText ms={entry.at_ms} mode="absolute" zone /></span>
					</div>
					<p class="small break">{actorLabel(entry)}</p>
					<p class="xs muted break">
						{#if resourceHref(entry) && entry.resource_id}
							<a class="row-link mono" href={resourceHref(entry)}>{resourceLabel(entry)}</a>
						{:else}
							{resourceLabel(entry)}
						{/if}
					</p>
					{#if hasDetails(entry)}
						<code class="xs mono break">{entry.metadata_json}</code>
					{/if}
				</li>
			{/each}
		</ul>

		{#if loadMoreError}
			<Alert tone="danger">Couldn't load more audit entries. {loadMoreError}</Alert>
		{/if}
		{#if nextCursor}
			<div class="load-more">
				<Button variant="secondary" busy={loadMoreBusy} busyLabel="Loading…" onclick={loadMore}>
					Load more entries
				</Button>
			</div>
		{/if}
	{/if}
</div>

<style>
	.load-more {
		display: flex;
		justify-content: center;
		padding: var(--space-2) 0;
	}
</style>
