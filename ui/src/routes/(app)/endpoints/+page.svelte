<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, errorMessage } from '#lib/api/client.ts';
	import { formatNumber, presetLabel } from '#lib/format.ts';
	import { watchStream } from '#lib/stores/stream.svelte.ts';
	import { toasts } from '#lib/stores/toasts.svelte.ts';
	import type { Endpoint, Settings } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import CreateEndpointDialog from '#lib/components/CreateEndpointDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('Endpoints');

	let endpoints = $state.raw<Endpoint[]>([]);
	let settings = $state.raw<Settings | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let createOpen = $state(false);
	let mounted = true;
	let loaded = false;
	let reloadTick = $state(0);

	async function load(showSkeleton: boolean) {
		if (showSkeleton) loading = true;
		try {
			const [eps, setRes] = await Promise.all([
				api.endpoints.list(),
				settings ? Promise.resolve(settings) : api.settings.get()
			]);
			if (!mounted) return;
			endpoints = eps.data;
			settings = setRes;
			error = null;
			loaded = true;
		} catch (err) {
			if (!mounted) return;
			if (showSkeleton || !loaded) error = errorMessage(err);
		} finally {
			if (mounted) loading = false;
		}
	}

	async function silentRefresh() {
		try {
			const eps = await api.endpoints.list();
			if (mounted) endpoints = eps.data;
		} catch {
			// Keep the current rows; a reconnect resync or next event retries.
		}
	}

	$effect(() => {
		mounted = true;
		const tick = reloadTick;
		void tick;
		if (!loaded || tick > 0) void load(!loaded);
		const stop = watchStream(
			['event.received', 'delivery.updated', 'config.updated'],
			() => {
				void silentRefresh();
			},
			200
		);
		return () => {
			mounted = false;
			stop();
		};
	});

	$effect(() => {
		if (page.url.searchParams.get('new') === '1') {
			createOpen = true;
			void goto('/endpoints', { replace: true, reset: false });
		}
	});

	function onCreated(endpoint: Endpoint, secret: string | null) {
		void secret;
		toasts.success(`Endpoint “${endpoint.name}” created.`);
		void load(false);
	}
</script>

<div class="page">
	<PageHeader
		title="Endpoints"
		description="Inboxes with one ingress URL each. Anyone with the URL can send events unless verification rejects them."
	>
		{#snippet actions()}
			<Button variant="primary" onclick={() => (createOpen = true)}>
				<Icon name="plus" size={16} /> New endpoint
			</Button>
		{/snippet}
	</PageHeader>

	{#if error && endpoints.length === 0}
		<Alert tone="danger" title="Couldn't load endpoints">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => load(true)}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if loading && endpoints.length === 0}
		<div class="panel" aria-busy="true">
			<p class="sr-only" role="status">Loading endpoints…</p>
			{#each Array.from({ length: 6 }) as _, i (i)}
				<div class="skeleton-row">
					<div class="grow stack-sm">
						<Skeleton width="35%" height="16px" />
						<Skeleton width="55%" height="12px" />
					</div>
					<Skeleton width="90px" height="22px" />
					<Skeleton width="60px" height="14px" />
				</div>
			{/each}
		</div>
	{:else if endpoints.length === 0}
		<div class="panel">
			<EmptyState icon="endpoints" title="No endpoints yet">
				An endpoint gives you a URL that accepts any HTTP request.
				{#snippet actions()}
					<Button variant="primary" onclick={() => (createOpen = true)}>Create endpoint</Button>
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		{#if error}
			<Alert tone="danger" title="Couldn't refresh endpoints">
				{error}
				{#snippet actions()}
					<Button variant="secondary" size="sm" onclick={() => load(false)}>Try again</Button>
				{/snippet}
			</Alert>
		{/if}

		<div class="table-wrap hide-until-wide">
			<table class="data">
				<caption class="sr-only">Endpoints</caption>
				<thead>
					<tr>
						<th scope="col">Endpoint</th>
						<th scope="col">Ingress URL</th>
						<th scope="col">Verification</th>
						<th scope="col">Events</th>
						<th scope="col">Routes</th>
						<th scope="col">Status</th>
					</tr>
				</thead>
				<tbody>
					{#each endpoints as ep (ep.id)}
						<tr>
							<td>
								<a class="row-link" href="/endpoints/{ep.id}">{ep.name}</a>
								<div class="xs mono muted">/in/{ep.slug}</div>
							</td>
							<td>
								<div class="url-cell">
									<span class="mono small break">{ep.ingress_url}</span>
									<CopyButton value={ep.ingress_url} label="Copy ingress URL for {ep.name}" />
								</div>
							</td>
							<td class="small nowrap">{presetLabel(ep.verification_preset)}</td>
							<td class="mono num">{formatNumber(ep.event_count)}</td>
							<td class="mono num">{formatNumber(ep.route_count)}</td>
							<td>
								{#if ep.paused}
									<span class="chip chip-warning"><Icon name="pause" size={13} /> Paused</span>
								{:else}
									<span class="chip chip-success">
										<Icon name="check-circle" size={13} /> Active
									</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<ul class="mobile-cards show-until-wide">
			{#each endpoints as ep (ep.id)}
				<li class="mobile-card">
					<div class="spread">
						<a class="row-link strong" href="/endpoints/{ep.id}">{ep.name}</a>
						{#if ep.paused}
							<span class="chip chip-warning"><Icon name="pause" size={13} /> Paused</span>
						{:else}
							<span class="chip chip-success"><Icon name="check-circle" size={13} /> Active</span>
						{/if}
					</div>
					<div class="url-cell">
						<span class="mono small break" title={ep.ingress_url}>/in/{ep.slug}</span>
						<CopyButton value={ep.ingress_url} label="Copy ingress URL for {ep.name}" />
					</div>
					<p class="xs muted">
						{presetLabel(ep.verification_preset)} · {formatNumber(ep.event_count)} events ·
						{formatNumber(ep.route_count)} routes
					</p>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<CreateEndpointDialog
	bind:open={createOpen}
	{settings}
	onclose={() => (createOpen = false)}
	oncreated={onCreated}
/>

<style>
	.url-cell {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}

	.url-cell > span {
		flex: 1 1 auto;
		min-width: 0;
	}
</style>
