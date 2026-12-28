<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, ApiError, errorMessage } from '#lib/api/client.ts';
	import { toasts } from '#lib/stores/toasts.svelte.ts';
	import type { Destination, Settings } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import DestinationForm from '#lib/components/DestinationForm.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';
	import UrlText from '#lib/components/UrlText.svelte';

	let id = $derived(page.params.id ?? '');
	let destination = $state.raw<Destination | null>(null);
	let settings = $state.raw<Settings | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let notFound = $state(false);
	let loadedId: string | null = null;
	let reloadTick = $state(0);
	let mounted = true;

	let pauseBusy = $state(false);
	let actionError = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);

	let deleteOpen = $state(false);

	async function load(first: boolean) {
		const myId = id;
		if (first) {
			loading = true;
			error = null;
			notFound = false;
		}
		try {
			const [d, s] = await Promise.all([api.destinations.get(myId), api.settings.get()]);
			if (!mounted || myId !== id) return;
			destination = d.destination;
			settings = s;
			loadedId = myId;
			setTitle(d.destination.name);
		} catch (err) {
			if (!mounted || myId !== id) return;
			const apiErr =
				err instanceof ApiError ? err : new ApiError('unknown', errorMessage(err), 500);
			if (apiErr.status === 404) notFound = true;
			else error = errorMessage(err);
		} finally {
			if (mounted && myId === id) loading = false;
		}
	}

	$effect(() => {
		mounted = true;
		const myId = id;
		const tick = reloadTick;
		void myId;
		void tick;
		const first = loadedId !== myId;
		if (first) {
			destination = null;
			actionError = null;
			statusMessage = null;
		}
		void load(first);
		return () => {
			mounted = false;
		};
	});

	async function togglePause() {
		if (!destination || pauseBusy) return;
		pauseBusy = true;
		actionError = null;
		try {
			const res = destination.paused
				? await api.destinations.resume(destination.id)
				: await api.destinations.pause(destination.id);
			destination = res.destination;
			statusMessage = res.destination.paused ? 'Destination paused.' : 'Destination resumed.';
		} catch (err) {
			actionError = errorMessage(err);
		} finally {
			pauseBusy = false;
		}
	}

	function onSaved(d: Destination) {
		destination = d;
		setTitle(d.name);
	}

	async function deleteDestination() {
		if (!destination) return;
		await api.destinations.remove(destination.id);
		toasts.success(`Destination “${destination.name}” deleted.`);
		deleteOpen = false;
		await goto('/destinations', { replace: true });
	}
</script>

{#if loading && !destination}
	<div class="page form-page">
		<div class="stack" aria-busy="true">
			<p class="sr-only" role="status">Loading destination…</p>
			<Skeleton width="180px" height="14px" />
			<Skeleton width="300px" height="30px" />
			<Skeleton width="100%" height="260px" radius="8px" />
		</div>
	</div>
{:else if notFound}
	<div class="page form-page">
		<div class="panel">
			<EmptyState icon="destinations" title="Destination not found." centered>
				It may have been deleted.
				{#snippet actions()}
					<a class="btn btn-primary" href="/destinations">Back to destinations</a>
				{/snippet}
			</EmptyState>
		</div>
	</div>
{:else if error && !destination}
	<div class="page form-page">
		<Alert tone="danger" title="Couldn't load this destination">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => reloadTick++}>Try again</Button>
			{/snippet}
		</Alert>
	</div>
{:else if destination}
	<div class="page form-page">
		<div class="stack-sm">
			<PageHeader
				title={destination.name}
				crumbs={[{ label: 'Destinations', href: '/destinations' }, { label: destination.name }]}
			>
				{#snippet meta()}
					<div class="row">
						{#if destination?.paused}
							<span class="chip chip-warning"><Icon name="pause" size={13} /> Paused</span>
						{:else}
							<span class="chip chip-success"><Icon name="check-circle" size={13} /> Active</span>
						{/if}
						{#if destination?.signing_secret_hint}
							<span class="chip chip-neutral"><Icon name="lock" size={13} /> Signed</span>
						{:else}
							<span class="chip chip-warning"><Icon name="shield-off" size={13} /> Unsigned</span>
						{/if}
						{#if destination?.breaker_open_until_ms && destination.breaker_open_until_ms > Date.now()}
							<span class="chip chip-danger">
								<Icon name="alert" size={13} /> Breaker open until <TimeText
									ms={destination.breaker_open_until_ms}
								/>
							</span>
						{/if}
						<span class="small muted">Updated <TimeText ms={destination?.updated_at_ms} /></span>
					</div>
				{/snippet}
				{#snippet actions()}
					<Button variant="secondary" busy={pauseBusy} onclick={togglePause}>
						<Icon name={destination?.paused ? 'play' : 'pause'} size={16} />
						{destination?.paused ? 'Resume' : 'Pause'}
					</Button>
				{/snippet}
			</PageHeader>

			<div class="stack-tight target-box">
				<span class="eyebrow">Target</span>
				<div class="url-row">
					<UrlText value="{destination.method} {destination.url}" />
					<span class="target-copy">
						<CopyButton value={destination.url} label="Copy destination URL" />
					</span>
				</div>
			</div>
		</div>

		{#if actionError}
			<Alert tone="danger">{actionError}</Alert>
		{/if}
		{#if statusMessage}
			<Alert tone="success" role="status">{statusMessage}</Alert>
		{/if}
		{#if destination.paused}
			<Alert tone="warning">
				This destination is paused. Routes still match events, but deliveries wait until it resumes.
			</Alert>
		{/if}

		<DestinationForm
			{destination}
			{settings}
			oncreated={() => {}}
			onsaved={onSaved}
			ondelete={() => (deleteOpen = true)}
		/>

		<ConfirmDialog
			bind:open={deleteOpen}
			title={`Delete destination “${destination.name}”?`}
			body={`${destination.method} ${destination.url} will stop receiving events. Routes that use it lose this destination, and routes left with none stop delivering. Existing deliveries and attempt logs stay. This can't be undone.`}
			confirmLabel="Delete destination"
			busyLabel="Deleting…"
			onconfirm={deleteDestination}
			onclose={() => (deleteOpen = false)}
		/>
	</div>
{/if}

<style>
	.target-box {
		min-width: 0;
	}

	.target-copy {
		display: inline-flex;
		flex: 0 0 auto;
		margin-left: auto;
	}
</style>
