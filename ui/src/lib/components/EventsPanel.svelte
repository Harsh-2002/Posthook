<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { api, errorMessage } from '../api/client.ts';
	import { prefs } from '../stores/prefs.svelte.ts';
	import {
		EVENT_TIME_RANGES,
		datetimeLocalToMs,
		parseTimeRange,
		rangeBounds,
		type EventTimeRange
	} from '../timeRange.ts';
	import {
		stream,
		streamStatusLabel,
		watchStream,
		type StreamEvent
	} from '../stores/stream.svelte.ts';
	import type { Endpoint, EventSummary } from '../types.ts';
	import Alert from './Alert.svelte';
	import BulkReplayDialog from './BulkReplayDialog.svelte';
	import Button from './Button.svelte';
	import CopyButton from './CopyButton.svelte';
	import Dialog from './Dialog.svelte';
	import EmptyState from './EmptyState.svelte';
	import EventInspector from './EventInspector.svelte';
	import Icon from './Icon.svelte';
	import MethodBadge from './MethodBadge.svelte';
	import SignatureChip from './SignatureChip.svelte';
	import Skeleton from './Skeleton.svelte';
	import TimeText from './TimeText.svelte';

	interface Props {
		endpoint: Endpoint;
		onresume?: () => void | Promise<void>;
		oncounts?: () => void;
	}
	let { endpoint, onresume, oncounts }: Props = $props();

	const urlQuery = page.url.searchParams;
	let qInput = $state(urlQuery.get('q') ?? '');
	let qDebounced = $state(urlQuery.get('q') ?? '');
	let eventTypeInput = $state(urlQuery.get('event_type') ?? '');
	let eventTypeDebounced = $state(urlQuery.get('event_type') ?? '');
	let method = $state(urlQuery.get('method') ?? '');
	let sig = $state(urlQuery.get('sig') ?? '');
	let timeRange = $state<EventTimeRange>(parseTimeRange(urlQuery.get('range')));
	let fromLocal = $state(urlQuery.get('from') ?? '');
	let toLocal = $state(urlQuery.get('to') ?? '');

	let events = $state.raw<EventSummary[]>([]);
	let nextCursor = $state<string | null>(null);
	let pageLoading = $state(true);
	let pageError = $state<string | null>(null);
	let loadMoreBusy = $state(false);
	let loadMoreError = $state<string | null>(null);
	let flashIds = $state<Record<string, boolean>>({});
	let selected = $state<Record<string, boolean>>({});
	let selectAllEl = $state<HTMLInputElement>();
	let bulkOpen = $state(false);
	let statusMessage = $state<string | null>(null);
	let testBusy = $state(false);
	let testError = $state<string | null>(null);
	let isWide = $state(false);
	let isCompact = $state(
		typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
	);
	let filtersOpen = $state(false);
	let rowLinks: Record<string, HTMLAnchorElement | undefined> = {};
	let lastActiveId: string | null = null;
	let firstFilterRun = true;
	let firstUrlRun = true;
	let gen = 0;

	// Primitive identity so parent refreshes (new endpoint objects) don't restart filters or polling.
	let endpointId = $derived(endpoint.id);
	let activeEventId = $derived(page.url.searchParams.get('event'));
	let selectedIds = $derived(Object.keys(selected).filter((id) => selected[id]));
	let filtersActive = $derived(
		Boolean(qDebounced || eventTypeDebounced || method || sig || timeRange)
	);
	let activeFilterCount = $derived(
		[eventTypeInput.trim(), method, sig, timeRange].filter(Boolean).length
	);
	let allSelected = $derived(events.length > 0 && events.every((e) => selected[e.id]));
	let someSelected = $derived(selectedIds.length > 0 && !allSelected);

	onMount(() => {
		const mq = window.matchMedia('(min-width: 1200px)');
		const update = () => (isWide = mq.matches);
		update();
		mq.addEventListener('change', update);
		const compactMq = window.matchMedia('(max-width: 767px)');
		const updateCompact = () => {
			isCompact = compactMq.matches;
			if (!isCompact) filtersOpen = false;
		};
		updateCompact();
		compactMq.addEventListener('change', updateCompact);
		return () => {
			mq.removeEventListener('change', update);
			compactMq.removeEventListener('change', updateCompact);
		};
	});

	$effect(() => {
		const el = selectAllEl;
		if (el) el.indeterminate = someSelected;
	});

	// Debounce the search box and event type input.
	$effect(() => {
		const raw = qInput;
		const timer = setTimeout(() => {
			qDebounced = raw.trim();
		}, 250);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		const raw = eventTypeInput;
		const timer = setTimeout(() => {
			eventTypeDebounced = raw.trim();
		}, 250);
		return () => clearTimeout(timer);
	});

	function filterTimeBounds(): { from_ms?: number; to_ms?: number } {
		if (timeRange === 'custom') {
			return { from_ms: datetimeLocalToMs(fromLocal), to_ms: datetimeLocalToMs(toLocal) };
		}
		return rangeBounds(timeRange);
	}

	function filterParams() {
		const bounds = filterTimeBounds();
		return {
			endpoint_id: endpointId,
			event_type: eventTypeDebounced || undefined,
			method: method || undefined,
			signature_state: sig || undefined,
			q: qDebounced || undefined,
			from_ms: bounds.from_ms,
			to_ms: bounds.to_ms,
			limit: 50
		};
	}

	async function loadFirst(showSkeleton: boolean) {
		const myGen = ++gen;
		if (showSkeleton) pageLoading = true;
		pageError = null;
		loadMoreError = null;
		try {
			const res = await api.events.list(filterParams());
			if (myGen !== gen) return;
			events = res.data;
			nextCursor = res.next_cursor;
		} catch (err) {
			if (myGen !== gen) return;
			pageError = errorMessage(err);
		} finally {
			if (myGen === gen) pageLoading = false;
		}
	}

	async function loadMore() {
		if (loadMoreBusy || !nextCursor) return;
		loadMoreBusy = true;
		loadMoreError = null;
		try {
			const res = await api.events.list({ ...filterParams(), cursor: nextCursor });
			const seen = new Set(events.map((e) => e.id));
			events = [...events, ...res.data.filter((e) => !seen.has(e.id))];
			nextCursor = res.next_cursor;
		} catch (err) {
			loadMoreError = errorMessage(err);
		} finally {
			loadMoreBusy = false;
		}
	}

	function markFlash(ids: string[]) {
		if (ids.length === 0) return;
		const next = { ...flashIds };
		for (const id of ids) next[id] = true;
		flashIds = next;
		setTimeout(() => {
			const copy = { ...flashIds };
			for (const id of ids) delete copy[id];
			flashIds = copy;
		}, 1300);
	}

	function matchesFilters(ev: EventSummary): boolean {
		if (method && ev.method !== method) return false;
		if (sig && ev.signature_state !== sig) return false;
		if (eventTypeDebounced && ev.event_type !== eventTypeDebounced) return false;
		const bounds = filterTimeBounds();
		if (bounds.from_ms !== undefined && ev.received_at_ms < bounds.from_ms) return false;
		if (bounds.to_ms !== undefined && ev.received_at_ms > bounds.to_ms) return false;
		const q = qDebounced.toLowerCase();
		if (!q) return true;
		const hay = `${ev.id} ${ev.external_id ?? ''} ${ev.event_type} ${ev.path}`.toLowerCase();
		return hay.includes(q);
	}

	function mergeFetched(res: { data: EventSummary[] }) {
		const known = new Set(events.map((e) => e.id));
		const updatedById = new Map(res.data.map((e) => [e.id, e]));
		const nextExisting = events.map((e) => updatedById.get(e.id) ?? e);
		const fresh = res.data.filter((e) => !known.has(e.id));
		if (fresh.length === 0) {
			events = nextExisting;
			return;
		}
		markFlash(fresh.map((e) => e.id));
		events = [...fresh, ...nextExisting].slice(0, 200);
	}

	async function syncFromApi() {
		if (pageLoading) return;
		const myGen = gen;
		const epId = endpointId;
		try {
			const res = await api.events.list(filterParams());
			if (myGen !== gen || epId !== endpointId) return;
			mergeFetched(res);
		} catch {
			// The next event or reconnect resync refreshes again.
		}
	}

	function onStreamEvent(evt: StreamEvent) {
		if (evt.type === 'event.received') {
			const ev = evt.data as EventSummary | null;
			if (!ev || !ev.id) {
				void syncFromApi();
				return;
			}
			// Full-text search covers headers/body which are not in EventSummary; let the server decide.
			if (qDebounced) {
				void syncFromApi();
				return;
			}
			if (ev.endpoint_id !== endpointId || !matchesFilters(ev)) return;
			if (events.some((e) => e.id === ev.id)) return;
			markFlash([ev.id]);
			events = [ev, ...events].slice(0, 200);
			oncounts?.();
			return;
		}
		if (evt.type === 'delivery.updated') {
			const data = evt.data as { endpoint_id?: string } | null;
			if (data?.endpoint_id && data.endpoint_id !== endpointId) return;
			void syncFromApi();
			return;
		}
		if (evt.type === 'config.updated') {
			void syncFromApi();
			return;
		}
		// ready / resync: catch up after reconnect.
		if (!pageLoading) void loadFirst(false);
	}

	// Reload when the endpoint or filters change; subscribe to the SSE stream for live updates.
	$effect(() => {
		const epId = endpointId;
		const m = method;
		const s = sig;
		const q = qDebounced;
		const et = eventTypeDebounced;
		const tr = timeRange;
		const fl = fromLocal;
		const tl = toLocal;
		void epId;
		void m;
		void s;
		void q;
		void et;
		void tr;
		void fl;
		void tl;
		selected = {};
		statusMessage = null;
		let active = true;
		let stopStream: (() => void) | null = null;
		void loadFirst(true).then(() => {
			if (!active) return;
			stopStream = watchStream(
				['event.received', 'delivery.updated', 'config.updated'],
				onStreamEvent,
				120
			);
		});
		return () => {
			active = false;
			stopStream?.();
		};
	});

	// Keep filters in the URL (replace, no navigation or focus change).
	$effect(() => {
		const q = qDebounced;
		const et = eventTypeDebounced;
		const m = method;
		const s = sig;
		const tr = timeRange;
		const fl = fromLocal;
		const tl = toLocal;
		void endpointId;
		if (firstFilterRun) {
			firstFilterRun = false;
			return;
		}
		// Read the live location without tracking it reactively: selecting an event updates
		// `?event=` and must not retrigger this filter-sync effect.
		const current = window.location.pathname + window.location.search;
		const url = new URL(window.location.href);
		for (const key of ['q', 'event_type', 'method', 'sig', 'range', 'from', 'to', 'event']) {
			url.searchParams.delete(key);
		}
		if (q) url.searchParams.set('q', q);
		if (et) url.searchParams.set('event_type', et);
		if (m) url.searchParams.set('method', m);
		if (s) url.searchParams.set('sig', s);
		if (tr) url.searchParams.set('range', tr);
		if (tr === 'custom') {
			if (fl) url.searchParams.set('from', fl);
			if (tl) url.searchParams.set('to', tl);
		}
		const target = url.pathname + url.search;
		if (target !== current) {
			void goto(target, { replace: true, reset: false });
		}
	});

	$effect(() => {
		if (activeEventId) lastActiveId = activeEventId;
		void firstUrlRun;
	});

	function clearFilters() {
		qInput = '';
		qDebounced = '';
		eventTypeInput = '';
		eventTypeDebounced = '';
		method = '';
		sig = '';
		timeRange = '';
		fromLocal = '';
		toLocal = '';
	}

	function selectEvent(id: string) {
		const url = new URL(page.url.href);
		url.searchParams.set('event', id);
		void goto(url.pathname + url.search, { replace: true, reset: false });
	}

	function closeInspector() {
		const url = new URL(page.url.href);
		url.searchParams.delete('event');
		const target = url.pathname + url.search;
		void goto(target, { replace: true, reset: false });
		const restoreId = lastActiveId;
		setTimeout(() => {
			if (restoreId) rowLinks[restoreId]?.focus();
		}, 0);
	}

	function eventHref(id: string) {
		const params = new URLSearchParams();
		if (qDebounced) params.set('q', qDebounced);
		if (eventTypeDebounced) params.set('event_type', eventTypeDebounced);
		if (method) params.set('method', method);
		if (sig) params.set('sig', sig);
		if (timeRange) params.set('range', timeRange);
		if (timeRange === 'custom') {
			if (fromLocal) params.set('from', fromLocal);
			if (toLocal) params.set('to', toLocal);
		}
		const back = `/endpoints/${endpointId}${params.toString() ? `?${params}` : ''}`;
		return `/events/${id}?back=${encodeURIComponent(back)}`;
	}

	function handleRowClick(event: MouseEvent, ev: EventSummary) {
		if (!isWide) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest('a, button, input, label')) return;
		event.preventDefault();
		selectEvent(ev.id);
	}

	function handleLinkClick(event: MouseEvent, ev: EventSummary) {
		if (!isWide) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
			return;
		event.preventDefault();
		selectEvent(ev.id);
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
			for (const e of events) next[e.id] = true;
			selected = next;
		}
	}

	function onReplayed(summary: {
		created: number;
		skipped: number;
		events: number;
		unmatched: number;
	}) {
		if (summary.events > 1) {
			const parts = [
				`Replay queued: ${summary.created} new ${summary.created === 1 ? 'delivery' : 'deliveries'} for ${summary.events} events.`
			];
			if (summary.unmatched > 0) {
				parts.push(
					`${summary.unmatched} ${summary.unmatched === 1 ? 'event has' : 'events have'} no matching route.`
				);
			}
			statusMessage = parts.join(' ');
		} else {
			statusMessage = `Replay queued: ${summary.created} new ${summary.created === 1 ? 'delivery' : 'deliveries'}.`;
		}
		selected = {};
		void loadFirst(false);
		oncounts?.();
	}

	async function sendTestEvent() {
		if (testBusy) return;
		testBusy = true;
		testError = null;
		try {
			await api.endpoints.testEvent(endpointId);
			statusMessage = 'Test event sent.';
			await loadFirst(false);
			oncounts?.();
		} catch (err) {
			testError = `Couldn't send the test event. ${errorMessage(err)}`;
		} finally {
			testBusy = false;
		}
	}

	let showingCount = $derived(events.length + (nextCursor ? '+' : ''));

	let rootEl: HTMLDivElement | undefined;

	function visibleRowLinks(): HTMLAnchorElement[] {
		if (!rootEl) return [];
		return Array.from(rootEl.querySelectorAll<HTMLAnchorElement>('[data-row-link]')).filter(
			(el) => el.offsetParent !== null
		);
	}

	// Scoped list shortcuts: active only while focus is inside the event list (Settings → Appearance).
	function onListKeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (target?.closest('dialog')) return;
		if (event.key === 'Escape') {
			if (selectedIds.length > 0) {
				selected = {};
				event.preventDefault();
			}
			if (event.target instanceof HTMLInputElement && event.target.type === 'search') {
				event.target.blur();
			}
			return;
		}
		if (!prefs.listShortcuts) return;
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const tag = target?.tagName.toLowerCase();
		if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable)
			return;
		const links = visibleRowLinks();
		const active = document.activeElement;
		const idx = links.findIndex((el) => el === active || (active !== null && el.contains(active)));
		const key = event.key;
		if (key === 'j' || key === 'k') {
			if (links.length === 0) return;
			event.preventDefault();
			let next = key === 'j' ? idx + 1 : idx - 1;
			if (idx === -1) next = key === 'j' ? 0 : links.length - 1;
			next = Math.max(0, Math.min(links.length - 1, next));
			links[next]?.focus();
		} else if (key === 'x') {
			if (idx < 0) return;
			const rowId = links[idx].dataset.rowId;
			if (!rowId) return;
			event.preventDefault();
			toggleSelected(rowId, !(selected[rowId] ?? false));
		} else if (key === 'r') {
			if (idx < 0) return;
			const rowId = links[idx].dataset.rowId;
			event.preventDefault();
			if (selectedIds.length === 0 && rowId) selected = { [rowId]: true };
			bulkOpen = true;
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

{#snippet filterFields()}
	<div class="field field-compact">
		<label class="field-label" for="events-type">Event type</label>
		<input
			id="events-type"
			class="input"
			type="text"
			placeholder="e.g. invoice.paid"
			autocomplete="off"
			spellcheck="false"
			bind:value={eventTypeInput}
		/>
	</div>
	<div class="field field-select">
		<label class="field-label" for="events-method">Method</label>
		<select id="events-method" class="select" bind:value={method}>
			<option value="">Any method</option>
			<option value="GET">GET</option>
			<option value="POST">POST</option>
			<option value="PUT">PUT</option>
			<option value="PATCH">PATCH</option>
			<option value="DELETE">DELETE</option>
		</select>
	</div>
	<div class="field field-select">
		<label class="field-label" for="events-sig">Signature</label>
		<select id="events-sig" class="select" bind:value={sig}>
			<option value="">Any signature</option>
			<option value="verified">Verified</option>
			<option value="invalid">Invalid signature</option>
			<option value="unverified">Unverified</option>
		</select>
	</div>
	<div class="field field-select">
		<label class="field-label" for="events-range">Time range</label>
		<select id="events-range" class="select" bind:value={timeRange}>
			{#each EVENT_TIME_RANGES as option (option.value)}
				<option value={option.value}>{option.label}</option>
			{/each}
		</select>
	</div>
	{#if timeRange === 'custom'}
		<div class="field field-time">
			<label class="field-label" for="events-from">From</label>
			<input
				id="events-from"
				class="input"
				type="datetime-local"
				aria-label="From time"
				bind:value={fromLocal}
			/>
		</div>
		<div class="field field-time">
			<label class="field-label" for="events-to">To</label>
			<input
				id="events-to"
				class="input"
				type="datetime-local"
				aria-label="To time"
				bind:value={toLocal}
			/>
		</div>
	{/if}
{/snippet}

<div class="events-panel" role="region" aria-label="Events" bind:this={rootEl}>
	{#if testError}
		<Alert tone="danger">{testError}</Alert>
	{/if}
	{#if statusMessage}
		<Alert tone="success" role="status">{statusMessage}</Alert>
	{/if}
	{#if endpoint.route_count === 0 && !pageLoading && events.length > 0}
		<Alert tone="info">
			No routes are enabled for this endpoint. Events are stored but not delivered.
			<a href="/endpoints/{endpoint.id}?tab=routes">Set up routes</a>
		</Alert>
	{/if}

	<div class="filter-bar events-filter">
		<div class="field search-field">
			<label class="field-label" for="events-search">Search events</label>
			<div class="search-wrap">
				<Icon name="search" size={16} />
				<input
					id="events-search"
					class="input"
					type="search"
					placeholder="Path, headers, body text, event ID…"
					autocomplete="off"
					spellcheck="false"
					bind:value={qInput}
				/>
			</div>
		</div>
		{#if !isCompact}
			{@render filterFields()}
			{#if filtersActive}
				<button type="button" class="btn btn-ghost clear-btn" onclick={clearFilters}>
					Clear filters
				</button>
			{/if}
		{:else}
			<div class="filter-mobile-actions">
				<Button
					variant="secondary"
					ariaHaspopup="dialog"
					ariaExpanded={filtersOpen}
					onclick={() => (filtersOpen = true)}
				>
					<Icon name="filter" size={15} /> Filters{#if activeFilterCount > 0}
						<span class="filter-count">{activeFilterCount}</span>{/if}
				</Button>
				{#if filtersActive}
					<Button variant="ghost" onclick={clearFilters}>Clear filters</Button>
				{/if}
			</div>
		{/if}
	</div>

	<div class="toolbar">
		<p class="small muted" role="status" aria-live="polite">
			{#if pageLoading}
				Loading events…
			{:else if events.length === 0}
				No events
			{:else}
				Showing {showingCount}
				{events.length === 1 && !nextCursor ? 'event' : 'events'}
			{/if}
		</p>
		{#if stream.status === 'reconnecting' || stream.status === 'offline'}
			<div class="row">
				<span class="chip chip-warning">
					<Icon name="refresh" size={13} />
					{streamStatusLabel(stream.status)}
				</span>
			</div>
		{/if}
	</div>

	{#if selectedIds.length > 0}
		<div class="bulk-bar" role="region" aria-label="Bulk actions">
			<span class="strong small" aria-live="polite">{selectedIds.length} selected</span>
			<Button variant="primary" size="sm" onclick={() => (bulkOpen = true)}>
				<Icon name="rotate" size={14} /> Replay {selectedIds.length}
				{selectedIds.length === 1 ? 'event' : 'events'}
			</Button>
			<Button variant="ghost" size="sm" onclick={() => (selected = {})}>Clear</Button>
		</div>
	{/if}

	{#if pageError && events.length === 0}
		<Alert tone="danger" title="Couldn't load events">
			{pageError}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => loadFirst(true)}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if pageLoading && events.length === 0}
		<div class="panel" aria-busy="true">
			<p class="sr-only" role="status">Loading events…</p>
			{#each Array.from({ length: 8 }) as _, i (i)}
				<div class="skeleton-row">
					<Skeleton width="20px" height="20px" />
					<Skeleton width="72px" height="14px" />
					<Skeleton width="48px" height="22px" />
					<Skeleton width="40%" height="14px" />
					<Skeleton width="105px" height="22px" />
				</div>
			{/each}
		</div>
	{:else if events.length === 0}
		<div class="panel">
			{#if filtersActive}
				<EmptyState icon="search" title="No events match these filters.">
					Try a different search, event type, method, signature, or time range.
					{#snippet actions()}
						<Button variant="secondary" onclick={clearFilters}>Clear filters</Button>
					{/snippet}
				</EmptyState>
			{:else if endpoint.paused}
				<EmptyState icon="pause" title="This endpoint is paused.">
					Requests get a 503 and aren't stored while paused.
					{#snippet actions()}
						{#if onresume}
							<Button variant="primary" onclick={onresume}>Resume endpoint</Button>
						{/if}
					{/snippet}
				</EmptyState>
			{:else}
				<EmptyState icon="inbox" title="No events yet">
					Send a request to this endpoint and it will appear here.
					{#snippet actions()}
						<Button variant="primary" busy={testBusy} busyLabel="Sending…" onclick={sendTestEvent}>
							Send test event
						</Button>
						<CopyButton value={endpoint.ingress_url} text="Copy URL" label="Copy ingress URL" />
					{/snippet}
				</EmptyState>
			{/if}
		</div>
	{:else}
		{#if pageError}
			<Alert tone="danger" title="Couldn't refresh events">
				{pageError}
				{#snippet actions()}
					<Button variant="secondary" size="sm" onclick={() => loadFirst(false)}>Try again</Button>
				{/snippet}
			</Alert>
		{/if}

		<div class={isWide && activeEventId ? 'workspace split' : 'workspace'}>
			<div class="list-pane">
				<!-- Desktop table -->
				<div class="table-wrap hide-until-wide">
					<table class="data events-table">
						<caption class="sr-only">Events for {endpoint.name}, newest first</caption>
						<thead>
							<tr>
								<th class="cell-check" scope="col">
									<input
										bind:this={selectAllEl}
										type="checkbox"
										checked={allSelected}
										onchange={toggleAll}
										aria-label="Select all loaded events"
										disabled={events.length === 0}
									/>
								</th>
								<th class="col-time" scope="col">Received</th>
								<th scope="col">Method</th>
								<th scope="col">Path</th>
								<th scope="col">Signature</th>
								<th class="col-fanout" scope="col">Fan-out</th>
							</tr>
						</thead>
						<tbody>
							{#each events as ev (ev.id)}
								<tr
									class={`${activeEventId === ev.id ? 'is-active' : ''} ${flashIds[ev.id] ? 'row-flash' : ''}`.trim()}
									onclick={(e) => handleRowClick(e, ev)}
								>
									<td class="cell-check">
										<input
											type="checkbox"
											checked={selected[ev.id] ?? false}
											onchange={(e) => toggleSelected(ev.id, e.currentTarget.checked)}
											aria-label="Select event {ev.id}, {ev.method} {ev.path || '/'}"
										/>
									</td>
									<td class="nowrap col-time">
										<TimeText ms={ev.received_at_ms} mode="clock" />
									</td>
									<td><MethodBadge method={ev.method} /></td>
									<td class="path-cell">
										<a
											bind:this={rowLinks[ev.id]}
											class="mono path-link break"
											href={eventHref(ev.id)}
											title={ev.path || '/'}
											data-row-link
											data-row-id={ev.id}
											onclick={(e) => handleLinkClick(e, ev)}
										>
											{ev.path || '/'}
										</a>
										{#if ev.query}<span class="mono xs muted">?{ev.query}</span>{/if}
									</td>
									<td><SignatureChip state={ev.signature_state} compact /></td>
									<td class="small muted nowrap col-fanout">
										{#if ev.delivery_count === 0}
											No routes matched
										{:else}
											{ev.delivery_count}
											{ev.delivery_count === 1 ? 'delivery' : 'deliveries'}{#if ev.dead_count > 0}, {ev.dead_count}
												dead{/if}
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<!-- Compact cards -->
				<ul class="mobile-cards show-until-wide">
					{#each events as ev (ev.id)}
						<li
							class={`mobile-card ${activeEventId === ev.id ? 'is-selected' : ''} ${flashIds[ev.id] ? 'row-flash' : ''}`.trim()}
						>
							<div class="card-row">
								<label class="card-check-hit">
									<input
										type="checkbox"
										class="card-check"
										checked={selected[ev.id] ?? false}
										onchange={(e) => toggleSelected(ev.id, e.currentTarget.checked)}
										aria-label="Select event {ev.id}, {ev.method} {ev.path || '/'}"
									/>
								</label>
								<div class="grow stack-sm">
									<div class="row">
										<MethodBadge method={ev.method} />
										<a
											class="mono break strong card-path"
											href={eventHref(ev.id)}
											data-row-link
											data-row-id={ev.id}
										>
											{ev.path || '/'}
										</a>
									</div>
									<div class="row small muted">
										<TimeText ms={ev.received_at_ms} />
										<SignatureChip state={ev.signature_state} compact />
										{#if ev.delivery_count > 0}
											<span>
												{ev.delivery_count}
												{ev.delivery_count === 1
													? 'delivery'
													: 'deliveries'}{#if ev.dead_count > 0}, {ev.dead_count} dead{/if}
											</span>
										{/if}
									</div>
								</div>
							</div>
						</li>
					{/each}
				</ul>

				{#if loadMoreError}
					<div class="stack-sm">
						<Alert tone="danger">Couldn't load more events. {loadMoreError}</Alert>
						<div>
							<Button variant="secondary" size="sm" onclick={loadMore}>Try again</Button>
						</div>
					</div>
				{/if}
				{#if nextCursor}
					<div class="load-more">
						<Button variant="secondary" busy={loadMoreBusy} busyLabel="Loading…" onclick={loadMore}>
							Load more events
						</Button>
					</div>
				{/if}
			</div>

			{#if isWide && activeEventId}
				<aside class="inspector-pane scroll-hidden" aria-label="Event inspector">
					{#key activeEventId}
						<EventInspector
							eventId={activeEventId}
							embedded
							backHref="/endpoints/{endpoint.id}"
							routesHref="/endpoints/{endpoint.id}?tab=routes"
							onclose={closeInspector}
							onreplayed={() => {
								void loadFirst(false);
								oncounts?.();
							}}
						/>
					{/key}
				</aside>
			{/if}
		</div>
	{/if}

	<BulkReplayDialog
		bind:open={bulkOpen}
		eventIds={selectedIds}
		onclose={() => (bulkOpen = false)}
		onreplayed={onReplayed}
	/>

	{#if isCompact}
		<Dialog
			bind:open={filtersOpen}
			title="Filter events"
			description="Filters apply as you change them."
			size="sm"
			onclose={() => (filtersOpen = false)}
		>
			{@render filterFields()}
			{#snippet footer()}
				{#if filtersActive}
					<Button variant="ghost" onclick={clearFilters}>Clear filters</Button>
				{/if}
				<Button variant="primary" onclick={() => (filtersOpen = false)}>Done</Button>
			{/snippet}
		</Dialog>
	{/if}
</div>

<style>
	.events-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.search-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}

	.search-wrap :global(svg) {
		position: absolute;
		left: var(--space-3);
		color: var(--color-ink-soft);
		pointer-events: none;
	}

	.search-wrap input {
		padding-left: calc(var(--space-3) + 16px + var(--space-2));
	}

	.filter-mobile-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex: 1 1 100%;
		min-width: 0;
	}

	.filter-mobile-actions :global(.btn:first-child) {
		flex: 1 1 auto;
	}

	.filter-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 20px;
		height: 20px;
		padding: 0 5px;
		border-radius: var(--radius-pill);
		background: var(--color-accent-soft);
		color: var(--color-accent-soft-ink);
		font-family: var(--font-mono);
		font-size: var(--text-mono-xs);
		font-weight: var(--weight-medium);
	}

	.toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
	}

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

	.workspace {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.workspace.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(var(--layout-inspector-min), 44%);
		align-items: start;
		gap: var(--space-5);
	}

	.workspace.split .col-time,
	.workspace.split .col-fanout {
		display: none;
	}

	.list-pane {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.inspector-pane {
		position: sticky;
		top: var(--space-4);
		max-height: calc(100dvh - var(--space-4) * 2);
		overflow-y: auto;
		overscroll-behavior: contain;
		background: var(--color-surface);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-surface);
		padding: var(--space-4);
		min-width: 0;
	}

	.events-table tr {
		cursor: default;
	}

	.workspace.split .events-table tbody tr {
		cursor: pointer;
	}

	.path-cell {
		max-width: 360px;
	}

	.path-link {
		color: var(--color-ink);
		text-decoration: none;
		font-size: var(--text-mono-sm);
	}

	.path-link:hover {
		color: var(--color-accent);
		text-decoration: underline;
	}

	.card-row {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		min-width: 0;
	}

	.card-check-hit {
		position: relative;
		display: inline-flex;
		flex: 0 0 auto;
		margin-top: 2px;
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

	@media (max-width: 767px) {
		.bulk-bar {
			position: sticky;
			bottom: calc(var(--layout-tabbar) + env(safe-area-inset-bottom) + var(--space-3));
			z-index: var(--z-sticky);
			box-shadow: var(--shadow-popover);
			background: var(--color-raised);
		}
	}
</style>
