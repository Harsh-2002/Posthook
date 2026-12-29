<script lang="ts">
	import { api, errorMessage } from '#lib/api/client.ts';
	import { hostOf, pluralize } from '#lib/format.ts';
	import { watchStream, type StreamEvent } from '#lib/stores/stream.svelte.ts';
	import { prefs } from '#lib/stores/prefs.svelte.ts';
	import type { DeliverySummary, Destination, Endpoint } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import MethodBadge from '#lib/components/MethodBadge.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('Dead letters');

	let items = $state.raw<DeliverySummary[]>([]);
	let nextCursor = $state<string | null>(null);
	let endpoints = $state.raw<Endpoint[]>([]);
	let destinations = $state.raw<Destination[]>([]);
	let retentionDays = $state<number | null>(null);
	let loading = $state(true);
	let loadedOnce = $state(false);
	let error = $state<string | null>(null);
	let endpointId = $state('');
	let destinationId = $state('');
	let selected = $state<Record<string, boolean>>({});
	let selectAllEl = $state<HTMLInputElement>();
	let loadMoreBusy = $state(false);
	let loadMoreError = $state<string | null>(null);
	let mounted = true;
	let gen = 0;

	let statusMessage = $state<string | null>(null);
	let statusTone = $state<'success' | 'warning'>('success');

	let retryOpen = $state(false);
	let retryIds = $state<string[]>([]);
	let deleteOpen = $state(false);
	let deleteIds = $state<string[]>([]);

	let rootEl: HTMLElement | undefined;

	let filtersActive = $derived(Boolean(endpointId || destinationId));
	let selectedIds = $derived(items.filter((d) => selected[d.id]).map((d) => d.id));
	let allSelected = $derived(items.length > 0 && items.every((d) => selected[d.id]));
	let someSelected = $derived(selectedIds.length > 0 && !allSelected);

	let retryBreakdown = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const id of retryIds) {
			const d = items.find((x) => x.id === id);
			if (!d) continue;
			counts.set(d.destination_name, (counts.get(d.destination_name) ?? 0) + 1);
		}
		return Array.from(counts.entries())
			.map(([name, count]) => `${name} (${count})`)
			.join(', ');
	});

	$effect(() => {
		const el = selectAllEl;
		if (el) el.indeterminate = someSelected;
	});

	function queryParams() {
		return {
			status: 'dead',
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
			items = res.data;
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
			const seen = new Set(items.map((d) => d.id));
			items = [...items, ...res.data.filter((d) => !seen.has(d.id))];
			nextCursor = res.next_cursor;
		} catch (err) {
			loadMoreError = errorMessage(err);
		} finally {
			loadMoreBusy = false;
		}
	}

	$effect(() => {
		mounted = true;
		const ep = endpointId;
		const dst = destinationId;
		void ep;
		void dst;
		if (endpoints.length === 0 && destinations.length === 0) {
			void Promise.all([
				api.endpoints.list(),
				api.destinations.list(),
				api.settings.get().catch(() => null)
			])
				.then(([eps, dsts, settings]) => {
					if (!mounted) return;
					endpoints = eps.data;
					destinations = dsts.data;
					if (settings) retentionDays = settings.dead_letter_retention_days;
				})
				.catch(() => {});
		}
		statusMessage = null;
		selected = {};
		void loadFirst(true);
		async function onStream(evt: StreamEvent) {
			if (!mounted) return;
			if (evt.type === 'ready' || evt.type === 'resync') {
				if (nextCursor === null) await loadFirst(false);
				return;
			}
			try {
				const res = await api.deliveries.list(queryParams());
				if (mounted && nextCursor === null) items = res.data;
			} catch {
				// Keep the current rows; reconnect resync retries.
			}
		}
		const stop = watchStream(
			['delivery.updated', 'config.updated'],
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

	function clearFilters() {
		endpointId = '';
		destinationId = '';
	}

	function toggleSelected(id: string, checked: boolean) {
		const next = { ...selected };
		if (checked) next[id] = true;
		else delete next[id];
		selected = next;
	}

	function toggleAll() {
		if (allSelected) {
			selected = {};
		} else {
			const next: Record<string, boolean> = {};
			for (const d of items) next[d.id] = true;
			selected = next;
		}
	}

	function openRetry(ids: string[]) {
		retryIds = ids;
		retryOpen = true;
	}

	function openDelete(ids: string[]) {
		deleteIds = ids;
		deleteOpen = true;
	}

	async function confirmRetry() {
		const ids = [...retryIds];
		const res = await api.deadLetters.retry(ids);
		const okIds = new Set(res.results.filter((r) => r.ok).map((r) => r.id));
		const failed = res.results.filter((r) => !r.ok);
		// Some servers report only failed entries; treat unlisted ids as succeeded when updated > 0.
		const succeeded = new Set<string>();
		for (const id of ids) {
			if (okIds.has(id)) succeeded.add(id);
			else if (!res.results.some((r) => r.id === id) && res.updated > 0) succeeded.add(id);
		}
		if (succeeded.size === 0 && failed.length > 0) {
			throw new Error(`Couldn't retry: ${failed[0].error ?? 'the server rejected the request.'}`);
		}
		retryOpen = false;
		items = items.filter((d) => !succeeded.has(d.id));
		const nextSelected = { ...selected };
		for (const id of succeeded) delete nextSelected[id];
		selected = nextSelected;
		if (failed.length > 0) {
			statusTone = 'warning';
			statusMessage = `${pluralize(succeeded.size, 'delivery', 'deliveries')} queued for retry. ${failed.length} couldn't be retried: ${failed[0].error ?? 'the event expired or was removed.'}`;
		} else {
			statusTone = 'success';
			statusMessage = `${pluralize(succeeded.size, 'delivery', 'deliveries')} queued for retry.`;
		}
		void loadFirst(false);
	}

	async function confirmDelete() {
		const ids = [...deleteIds];
		const res = await api.deadLetters.remove(ids);
		deleteOpen = false;
		const removed = new Set(ids);
		items = items.filter((d) => !removed.has(d.id));
		selected = {};
		statusTone = 'success';
		statusMessage = `${pluralize(res.deleted, 'dead letter')} deleted.`;
		void loadFirst(false);
	}

	// Scoped list shortcuts: active only while focus is inside the list (Settings → Appearance).
	function onListKeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (target?.closest('dialog')) return;
		if (event.key === 'Escape') {
			if (selectedIds.length > 0) {
				selected = {};
				event.preventDefault();
			}
			return;
		}
		if (!prefs.listShortcuts) return;
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const tag = target?.tagName.toLowerCase();
		if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable)
			return;
		const links = Array.from(
			rootEl?.querySelectorAll<HTMLAnchorElement>('[data-row-link]') ?? []
		).filter((el) => el.offsetParent !== null);
		const active = document.activeElement as HTMLElement | null;
		const idx = links.findIndex((el) => el === active || el.contains(active));
		if (event.key === 'j' || event.key === 'k') {
			if (links.length === 0) return;
			event.preventDefault();
			let next = event.key === 'j' ? idx + 1 : idx - 1;
			if (idx === -1) next = event.key === 'j' ? 0 : links.length - 1;
			next = Math.max(0, Math.min(links.length - 1, next));
			links[next]?.focus();
		} else if (event.key === 'x') {
			if (idx < 0) return;
			const rowId = links[idx].dataset.rowId;
			if (!rowId) return;
			event.preventDefault();
			toggleSelected(rowId, !(selected[rowId] ?? false));
		} else if (event.key === 'r') {
			if (idx < 0) return;
			const rowId = links[idx].dataset.rowId;
			event.preventDefault();
			if (selectedIds.length > 0) openRetry(selectedIds);
			else if (rowId) openRetry([rowId]);
		}
	}

	$effect(() => {
		const el = rootEl;
		if (!el) return;
		const handler = (event: KeyboardEvent) => onListKeydown(event);
		el.addEventListener('keydown', handler);
		return () => el.removeEventListener('keydown', handler);
	});
</script>

<div class="page" role="region" aria-label="Dead letters" bind:this={rootEl}>
	<PageHeader
		title="Dead letters"
		description={retentionDays
			? `Deliveries that failed permanently or ran out of retries. Kept for ${retentionDays} days.`
			: 'Deliveries that failed permanently or ran out of retries.'}
	/>

	<div class="filter-bar">
		<div class="field">
			<label class="field-label" for="dl-endpoint">Endpoint</label>
			<select id="dl-endpoint" class="select" bind:value={endpointId}>
				<option value="">All endpoints</option>
				{#each endpoints as ep (ep.id)}
					<option value={ep.id}>{ep.name}</option>
				{/each}
			</select>
		</div>
		<div class="field">
			<label class="field-label" for="dl-destination">Destination</label>
			<select id="dl-destination" class="select" bind:value={destinationId}>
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

	{#if statusMessage}
		<Alert tone={statusTone} role="status">
			{statusMessage}
			<a href="/deliveries">View in Deliveries</a>
		</Alert>
	{/if}

	{#if selectedIds.length > 0}
		<div class="bulk-bar" role="region" aria-label="Bulk actions">
			<span class="strong small" aria-live="polite">{selectedIds.length} selected</span>
			<Button variant="primary" size="sm" onclick={() => openRetry(selectedIds)}>
				<Icon name="refresh" size={16} /> Retry {selectedIds.length}
				{selectedIds.length === 1 ? 'delivery' : 'deliveries'}
			</Button>
			<Button variant="quiet-danger" size="sm" onclick={() => openDelete(selectedIds)}>
				<Icon name="trash" size={16} /> Delete {selectedIds.length} dead {selectedIds.length === 1
					? 'letter'
					: 'letters'}
			</Button>
			<Button variant="ghost" size="sm" onclick={() => (selected = {})}>Clear</Button>
		</div>
	{/if}

	{#if error && items.length === 0}
		<Alert tone="danger" title="Couldn't load dead letters">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => loadFirst(true)}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if loading && items.length === 0}
		<div class="panel" aria-busy="true">
			<p class="sr-only" role="status">Loading dead letters…</p>
			{#each Array.from({ length: 6 }) as _, i (i)}
				<div class="skeleton-row">
					<Skeleton width="20px" height="20px" />
					<Skeleton width="70px" height="22px" />
					<Skeleton width="35%" height="14px" />
					<Skeleton width="120px" height="14px" />
				</div>
			{/each}
		</div>
	{:else if items.length === 0}
		<div class="panel">
			{#if filtersActive}
				<EmptyState icon="search" title="No dead letters match these filters.">
					Try another endpoint or destination.
					{#snippet actions()}
						<Button variant="secondary" onclick={clearFilters}>Clear filters</Button>
					{/snippet}
				</EmptyState>
			{:else}
				<EmptyState icon="dead-letters" title="No dead letters">
					Deliveries that fail permanently or run out of retries end up here so you can inspect and
					retry them.
					{#snippet actions()}
						<a class="btn btn-secondary" href="/deliveries">View deliveries</a>
					{/snippet}
				</EmptyState>
			{/if}
		</div>
	{:else}
		<div class="table-wrap hide-until-wide">
			<table class="data">
				<caption class="sr-only">Dead letters, newest first</caption>
				<thead>
					<tr>
						<th class="cell-check" scope="col">
							<input
								bind:this={selectAllEl}
								type="checkbox"
								checked={allSelected}
								onchange={toggleAll}
								aria-label="Select all dead letters on this page"
							/>
						</th>
						<th scope="col">Event</th>
						<th scope="col">Destination</th>
						<th scope="col">Reason</th>
						<th scope="col">Dead since</th>
						<th scope="col"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each items as d (d.id)}
						<tr>
							<td class="cell-check">
								<input
									type="checkbox"
									checked={selected[d.id] ?? false}
									onchange={(e) => toggleSelected(d.id, e.currentTarget.checked)}
									aria-label="Select dead letter {d.id}, {d.event.method} {d.event.path ||
										'/'} to {d.destination_name}"
								/>
							</td>
							<td>
								<div class="row-nowrap">
									<MethodBadge method={d.event.method} />
									<a
										class="row-link mono small break grow"
										href="/events/{d.event_id}?back=/dead-letters"
										data-row-link
										data-row-id={d.id}
									>
										{d.event.path || '/'}
									</a>
								</div>
								<div class="xs muted break">{d.event.endpoint_slug}</div>
							</td>
							<td>
								<a class="row-link" href="/deliveries/{d.id}">{d.destination_name}</a>
								<div class="xs muted break">{hostOf(d.destination_url)}</div>
								<div class="xs muted">Attempts {d.attempts_total} of {d.max_attempts}</div>
							</td>
							<td class="small break reason-cell">
								{d.dead_reason ??
									d.last_error ??
									(d.last_http_status ? `HTTP ${d.last_http_status}` : 'Failed permanently')}
							</td>
							<td class="small"><TimeText ms={d.updated_at_ms} /></td>
							<td class="cell-actions">
								<Button variant="secondary" size="sm" onclick={() => openRetry([d.id])}>
									Retry
								</Button>
								<Button variant="quiet-danger" size="sm" onclick={() => openDelete([d.id])}>
									Delete
								</Button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<ul class="mobile-cards show-until-wide">
			{#each items as d (d.id)}
				<li class="mobile-card {selected[d.id] ? 'is-selected' : ''}">
					<div class="row-nowrap card-row">
						<label class="card-check-hit">
							<input
								type="checkbox"
								class="card-check"
								checked={selected[d.id] ?? false}
								onchange={(e) => toggleSelected(d.id, e.currentTarget.checked)}
								aria-label="Select dead letter {d.id}, {d.event.method} {d.event.path ||
									'/'} to {d.destination_name}"
							/>
						</label>
						<div class="grow stack-sm">
							<div class="row">
								<MethodBadge method={d.event.method} />
								<a
									class="mono break strong card-path grow"
									href="/events/{d.event_id}?back=/dead-letters"
									data-row-link
									data-row-id={d.id}
								>
									{d.event.path || '/'}
								</a>
							</div>
							<div class="stack-tight">
								<a class="row-link small" href="/deliveries/{d.id}">{d.destination_name}</a>
								<span class="muted mono xs break">{hostOf(d.destination_url)}</span>
							</div>
							<p class="xs break">{d.dead_reason ?? d.last_error ?? 'Failed permanently'}</p>
							<p class="xs muted">
								Dead <TimeText ms={d.updated_at_ms} /> · {d.event.endpoint_slug} · attempts {d.attempts_total}
								of {d.max_attempts}
							</p>
							<div class="row">
								<Button variant="secondary" size="sm" onclick={() => openRetry([d.id])}>
									Retry now
								</Button>
								<Button variant="quiet-danger" size="sm" onclick={() => openDelete([d.id])}>
									Delete
								</Button>
							</div>
						</div>
					</div>
				</li>
			{/each}
		</ul>

		{#if loadMoreError}
			<Alert tone="danger">Couldn't load more dead letters. {loadMoreError}</Alert>
		{/if}
		{#if nextCursor}
			<div class="load-more">
				<Button variant="secondary" busy={loadMoreBusy} busyLabel="Loading…" onclick={loadMore}>
					Load more dead letters
				</Button>
			</div>
		{/if}
	{/if}
</div>

<ConfirmDialog
	bind:open={retryOpen}
	title="Retry {pluralize(retryIds.length, 'delivery', 'deliveries')}?"
	body={`PostHook will try each destination again now: ${retryBreakdown || 'selected destinations'}.`}
	confirmLabel="Retry {retryIds.length} {retryIds.length === 1 ? 'delivery' : 'deliveries'}"
	busyLabel="Starting retries…"
	tone="primary"
	onclose={() => (retryOpen = false)}
	onconfirm={confirmRetry}
/>

<ConfirmDialog
	bind:open={deleteOpen}
	title="Delete {pluralize(deleteIds.length, 'dead letter')}?"
	body="Their payloads and attempt logs are removed permanently. This can't be undone."
	confirmLabel="Delete {deleteIds.length} dead {deleteIds.length === 1 ? 'letter' : 'letters'}"
	busyLabel="Deleting…"
	onclose={() => (deleteOpen = false)}
	onconfirm={confirmDelete}
/>

<style>
	.bulk-bar {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		padding: var(--space-2) var(--space-3);
		background: var(--color-accent-soft);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-control);
	}

	.reason-cell {
		max-width: 260px;
	}

	.card-row {
		align-items: flex-start;
	}

	.card-check-hit {
		position: relative;
		display: inline-flex;
		flex: 0 0 auto;
		margin-top: var(--space-half);
	}

	.card-check {
		width: 20px;
		height: 20px;
		margin: 0;
	}

	@media (pointer: coarse) {
		.card-check-hit::before {
			content: '';
			position: absolute;
			inset: -12px;
		}
	}

	.card-path {
		color: var(--color-ink);
		text-decoration: none;
	}

	.load-more {
		display: flex;
		justify-content: center;
		padding: var(--space-2) 0;
	}

	@media (max-width: 767px) {
		.bulk-bar {
			position: sticky;
			bottom: calc(var(--layout-tabbar) + env(safe-area-inset-bottom) + var(--space-2));
			z-index: var(--z-sticky);
			box-shadow: var(--shadow-popover);
			background: var(--color-raised);
		}
	}
</style>
