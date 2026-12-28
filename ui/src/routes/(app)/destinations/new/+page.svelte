<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, errorMessage } from '#lib/api/client.ts';
	import type { Destination, Settings } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import DestinationForm from '#lib/components/DestinationForm.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SecretDialog from '#lib/components/SecretDialog.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import { setTitle } from '#lib/title.ts';
	import UrlText from '#lib/components/UrlText.svelte';

	setTitle('Add destination');

	let settings = $state.raw<Settings | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let mounted = true;
	let created = $state<{ destination: Destination; secret: string | null } | null>(null);
	let secretOpen = $state(false);

	async function load() {
		loading = true;
		error = null;
		try {
			const res = await api.settings.get();
			if (!mounted) return;
			settings = res;
		} catch (err) {
			if (!mounted) return;
			error = errorMessage(err);
		} finally {
			if (mounted) loading = false;
		}
	}

	$effect(() => {
		mounted = true;
		void load();
		return () => {
			mounted = false;
		};
	});

	async function onCreated(destination: Destination, secret: string | null) {
		created = { destination, secret };
		if (secret) {
			secretOpen = true;
		} else {
			await goto(`/destinations/${destination.id}`, { replace: true });
		}
	}

	async function finishReveal() {
		const id = created?.destination.id;
		secretOpen = false;
		created = null;
		if (id) await goto(`/destinations/${id}`, { replace: true });
	}
</script>

<div class="page form-page">
	<PageHeader
		title="Add destination"
		crumbs={[{ label: 'Destinations', href: '/destinations' }, { label: 'Add destination' }]}
		description="Choose where matching events go, how requests are signed, and which headers travel with them."
	/>

	{#if error}
		<Alert tone="danger" title="Couldn't load settings">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={load}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if loading}
		<div class="stack" aria-busy="true">
			<p class="sr-only" role="status">Loading…</p>
			<Skeleton width="100%" height="200px" radius="8px" />
			<Skeleton width="100%" height="140px" radius="8px" />
		</div>
	{:else if created}
		<div class="panel">
			<div class="panel-body stack">
				<Alert tone="success" title="Destination created">
					{created.destination.name} is ready. Copy the signing secret before continuing — it won't be
					shown again.
				</Alert>
				<div class="field">
					<span class="field-label">Destination URL</span>
					<div class="url-row">
						<UrlText value="{created.destination.method} {created.destination.url}" />
						<CopyButton value={created.destination.url} label="Copy destination URL" />
					</div>
				</div>
				<div class="form-actions">
					<Button variant="primary" onclick={() => (secretOpen = true)}>
						Show signing secret again
					</Button>
				</div>
			</div>
		</div>
	{:else}
		<DestinationForm
			destination={null}
			{settings}
			oncreated={onCreated}
			onsaved={() => {}}
			ondelete={() => {}}
		/>
	{/if}
</div>

{#if created?.secret}
	<SecretDialog
		bind:open={secretOpen}
		title="Destination created"
		valueLabel="Signing secret"
		value={created.secret}
		warning="Copy this signing secret now. It won't be shown again. Use it to verify the X-Posthook-Signature header on deliveries."
		onclose={finishReveal}
	/>
{/if}
