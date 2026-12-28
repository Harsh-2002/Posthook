<script lang="ts">
	import { api, errorMessage } from '#lib/api/client.ts';
	import { hostOf } from '#lib/format.ts';
	import { watchStream } from '#lib/stores/stream.svelte.ts';
	import type { Destination, Settings } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import MethodBadge from '#lib/components/MethodBadge.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('Destinations');

	let destinations = $state.raw<Destination[]>([]);
	let settings = $state.raw<Settings | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let loaded = false;
	let mounted = true;
	let reloadTick = $state(0);

	async function load(showSkeleton: boolean) {
		if (showSkeleton) loading = true;
		try {
			const [dst, setRes] = await Promise.all([
				api.destinations.list(),
				settings ? Promise.resolve(settings) : api.settings.get()
			]);
			if (!mounted) return;
			destinations = dst.data;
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

	$effect(() => {
		mounted = true;
		const tick = reloadTick;
		void tick;
		void load(!loaded);
		async function refreshDestinations() {
			try {
				const dst = await api.destinations.list();
				if (mounted) destinations = dst.data;
			} catch {
				// Keep the current rows; reconnect resync retries.
			}
		}
		const stop = watchStream(
			['event.received', 'delivery.updated', 'config.updated'],
			() => {
				void refreshDestinations();
			},
			200
		);
		return () => {
			mounted = false;
			stop();
		};
	});
	void settings;
</script>

<div class="page">
	<PageHeader title="Destinations" description="Reusable HTTPS targets for route deliveries.">
		{#snippet actions()}
			<a class="btn btn-primary" href="/destinations/new">
				<Icon name="plus" size={16} /> Add destination
			</a>
		{/snippet}
	</PageHeader>

	{#if error && destinations.length === 0}
		<Alert tone="danger" title="Couldn't load destinations">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => load(true)}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if loading && destinations.length === 0}
		<div class="panel" aria-busy="true">
			<p class="sr-only" role="status">Loading destinations…</p>
			{#each Array.from({ length: 5 }) as _, i (i)}
				<div class="skeleton-row">
					<div class="grow stack-sm">
						<Skeleton width="30%" height="16px" />
						<Skeleton width="55%" height="12px" />
					</div>
					<Skeleton width="80px" height="22px" />
				</div>
			{/each}
		</div>
	{:else if destinations.length === 0}
		<div class="panel">
			<EmptyState icon="destinations" title="No destinations yet">
				A destination is an HTTPS URL where PostHook sends matching events.
				{#snippet actions()}
					<a class="btn btn-primary" href="/destinations/new">Add destination</a>
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		{#if error}
			<Alert tone="danger" title="Couldn't refresh destinations">
				{error}
				{#snippet actions()}
					<Button variant="secondary" size="sm" onclick={() => load(false)}>Try again</Button>
				{/snippet}
			</Alert>
		{/if}

		<div class="table-wrap hide-until-wide">
			<table class="data">
				<caption class="sr-only">Destinations</caption>
				<thead>
					<tr>
						<th scope="col">Destination</th>
						<th scope="col">URL</th>
						<th scope="col">Method</th>
						<th scope="col">Signing</th>
						<th scope="col">Extra headers</th>
						<th scope="col">Status</th>
					</tr>
				</thead>
				<tbody>
					{#each destinations as d (d.id)}
						<tr>
							<td>
								<a class="row-link" href="/destinations/{d.id}">{d.name}</a>
								<div class="xs mono muted">{hostOf(d.url)}</div>
							</td>
							<td class="url-cell"><span class="mono small break">{d.url}</span></td>
							<td><MethodBadge method={d.method} /></td>
							<td>
								{#if d.signing_secret_hint}
									<span class="chip chip-success">
										<Icon name="lock" size={13} /> ····{d.signing_secret_hint}
									</span>
									{#if d.previous_signing_secret_hint && d.previous_signing_secret_until_ms}
										<div class="xs muted">
											Previous ····{d.previous_signing_secret_hint} until <TimeText
												ms={d.previous_signing_secret_until_ms}
											/>
										</div>
									{/if}
								{:else}
									<span class="chip chip-warning">
										<Icon name="shield-off" size={13} /> Unsigned
									</span>
								{/if}
							</td>
							<td class="small">
								{#if d.extra_header_names.length > 0}
									<span class="mono xs break">{d.extra_header_names.join(', ')}</span>
								{:else}
									<span class="muted">None</span>
								{/if}
							</td>
							<td>
								<div class="row">
									{#if d.paused}
										<span class="chip chip-warning"><Icon name="pause" size={13} /> Paused</span>
									{:else}
										<span class="chip chip-success">
											<Icon name="check-circle" size={13} /> Active
										</span>
									{/if}
									{#if d.breaker_open_until_ms && d.breaker_open_until_ms > Date.now()}
										<span class="chip chip-danger">
											<Icon name="alert" size={13} /> Breaker open
										</span>
									{/if}
								</div>
								{#if d.breaker_open_until_ms && d.breaker_open_until_ms > Date.now()}
									<div class="xs muted">Until <TimeText ms={d.breaker_open_until_ms} /></div>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<ul class="mobile-cards show-until-wide">
			{#each destinations as d (d.id)}
				<li class="mobile-card">
					<div class="spread">
						<a class="row-link strong" href="/destinations/{d.id}">{d.name}</a>
						{#if d.paused}
							<span class="chip chip-warning"><Icon name="pause" size={13} /> Paused</span>
						{:else}
							<span class="chip chip-success"><Icon name="check-circle" size={13} /> Active</span>
						{/if}
					</div>
					<div class="row">
						<MethodBadge method={d.method} />
						<span class="mono small break grow">{d.url}</span>
					</div>
					<div class="row">
						{#if d.signing_secret_hint}
							<span class="chip chip-success">
								<Icon name="lock" size={13} /> Secret set ····{d.signing_secret_hint}
							</span>
						{:else}
							<span class="chip chip-warning"><Icon name="shield-off" size={13} /> Unsigned</span>
						{/if}
						{#if d.extra_header_names.length > 0}
							<span class="chip chip-neutral mono">
								{d.extra_header_names.length}
								{d.extra_header_names.length === 1 ? 'header' : 'headers'}
							</span>
						{/if}
						{#if d.breaker_open_until_ms && d.breaker_open_until_ms > Date.now()}
							<span class="chip chip-danger"><Icon name="alert" size={13} /> Breaker open</span>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.url-cell {
		max-width: 380px;
		min-width: 0;
	}
</style>
