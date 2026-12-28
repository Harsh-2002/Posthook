<script lang="ts">
	import { api, errorMessage } from '../api/client.ts';
	import { hostOf, pluralize } from '../format.ts';
	import type { ReplayResult, Route } from '../types.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import Dialog from './Dialog.svelte';
	import Icon from './Icon.svelte';

	interface Props {
		open: boolean;
		eventId: string;
		endpointId: string;
		routesHref: string;
		onclose: () => void;
		onreplayed: (result: ReplayResult, label: string) => void;
	}
	let {
		open = $bindable(),
		eventId,
		endpointId,
		routesHref,
		onclose,
		onreplayed
	}: Props = $props();

	let routes = $state<Route[]>([]);
	let selected = $state<Record<string, boolean>>({});
	let loading = $state(false);
	let loadError = $state<string | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);

	let enabledRoutes = $derived(routes.filter((r) => r.enabled));
	let selectedRoutes = $derived(enabledRoutes.filter((r) => selected[r.id]));
	let destinationNames = $derived.by(() => {
		const names: string[] = [];
		for (const route of selectedRoutes) {
			for (const d of route.destinations) {
				if (!names.includes(d.name)) names.push(d.name);
			}
		}
		return names;
	});

	$effect(() => {
		if (open) void load();
	});

	async function load() {
		loading = true;
		loadError = null;
		error = null;
		try {
			const res = await api.routes.list(endpointId);
			routes = res.data;
			const next: Record<string, boolean> = {};
			for (const r of routes) if (r.enabled) next[r.id] = true;
			selected = next;
		} catch (err) {
			loadError = errorMessage(err);
		} finally {
			loading = false;
		}
	}

	async function confirm() {
		if (busy || selectedRoutes.length === 0) return;
		busy = true;
		error = null;
		try {
			const allSelected = selectedRoutes.length === enabledRoutes.length;
			const input = allSelected ? {} : { route_ids: selectedRoutes.map((r) => r.id) };
			const result = await api.events.replay(eventId, input);
			onreplayed(
				result,
				`Replay queued: ${pluralize(result.created, 'new delivery', 'new deliveries')}.`
			);
			onclose();
		} catch (err) {
			error = errorMessage(err);
		} finally {
			busy = false;
		}
	}

	function toggleAll() {
		const allOn = selectedRoutes.length === enabledRoutes.length;
		const next: Record<string, boolean> = {};
		for (const r of enabledRoutes) next[r.id] = !allOn;
		selected = next;
	}
</script>

<Dialog
	bind:open
	title="Replay this event?"
	description="PostHook queues new deliveries using the routes enabled now. The original event, deliveries, and attempts aren't changed."
	{onclose}
	{busy}
>
	{#if error}
		<Alert tone="danger">{error}</Alert>
	{/if}

	{#if loading}
		<p class="muted" role="status">Checking enabled routes…</p>
	{:else if loadError}
		<Alert tone="danger" title="Couldn't load routes">
			{loadError}
			<button type="button" class="btn-link" onclick={load}>Try again</button>
		</Alert>
	{:else if enabledRoutes.length === 0}
		<Alert tone="warning" title="No enabled routes match now">
			No enabled routes exist for this endpoint. Add a route to send this event to a destination.
		</Alert>
		<p class="small muted">
			Replay uses the routes enabled at replay time, not the routes that existed when the event
			arrived.
		</p>
	{:else}
		<div class="stack-sm">
			<p class="small">
				<strong>
					{pluralize(selectedRoutes.length, 'route')} · {pluralize(
						destinationNames.length,
						'destination'
					)}
				</strong>
			</p>
			<p class="small muted">
				{destinationNames.slice(0, 6).join(', ')}{#if destinationNames.length > 6}
					and {destinationNames.length - 6} more{/if}
			</p>
		</div>
		<fieldset class="stack-sm">
			<legend class="field-label">Routes to replay through</legend>
			<div class="stack-tight">
				{#each enabledRoutes as route (route.id)}
					<label class="check-row">
						<input
							type="checkbox"
							checked={selected[route.id] ?? false}
							onchange={(e) => (selected = { ...selected, [route.id]: e.currentTarget.checked })}
						/>
						<span class="check-text">
							<span class="strong">{route.name}</span>
							<span class="check-hint">
								{route.destinations.map((d) => `${d.name} (${hostOf(d.url)})`).join(', ') ||
									'No destinations'}
							</span>
						</span>
					</label>
				{/each}
			</div>
		</fieldset>
		<div class="row">
			<Button variant="ghost" size="sm" onclick={toggleAll}>
				{selectedRoutes.length === enabledRoutes.length
					? 'Clear selection'
					: 'Select all enabled routes'}
			</Button>
		</div>
	{/if}

	{#snippet footer()}
		{#if enabledRoutes.length === 0 && !loading}
			<Button variant="secondary" href={routesHref} onclick={onclose}>Go to routes</Button>
			<Button variant="primary" onclick={onclose}>Close</Button>
		{:else}
			<Button variant="secondary" onclick={onclose} disabled={busy}>Cancel</Button>
			<Button
				variant="primary"
				{busy}
				busyLabel="Replaying…"
				disabled={loading || selectedRoutes.length === 0}
				onclick={confirm}
			>
				<Icon name="rotate" size={16} /> Replay event
			</Button>
		{/if}
	{/snippet}
</Dialog>
