<script lang="ts">
	import { api, errorMessage } from '../api/client.ts';
	import { presetLabel } from '../format.ts';
	import type { Endpoint, VerificationPreset } from '../types.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import CopyButton from './CopyButton.svelte';
	import Dialog from './Dialog.svelte';
	import Field from './Field.svelte';
	import Input from './Input.svelte';
	import SecretReveal from './SecretReveal.svelte';
	import UrlText from './UrlText.svelte';

	interface Props {
		open: boolean;
		onclose: () => void;
		oncreated: (endpoint: Endpoint, secret: string | null) => void;
	}
	let { open = $bindable(), onclose, oncreated }: Props = $props();

	let name = $state('');
	let preset = $state<VerificationPreset>('posthook');
	let nameError = $state<string | null>(null);
	let formError = $state<string | null>(null);
	let busy = $state(false);
	let created = $state<{ endpoint: Endpoint; secret: string | null } | null>(null);

	$effect(() => {
		if (open) {
			name = '';
			preset = 'posthook';
			nameError = null;
			formError = null;
			busy = false;
			created = null;
		}
	});

	function onNameInput(value: string) {
		name = value;
		nameError = null;
	}

	async function create() {
		if (busy) return;
		nameError = !name.trim() ? 'Enter a name for the endpoint.' : null;
		if (nameError) {
			document.getElementById('new-ep-name')?.focus();
			return;
		}
		busy = true;
		formError = null;
		try {
			const res = await api.endpoints.create({
				name: name.trim(),
				verification_preset: preset
			});
			if (res.secret) {
				created = { endpoint: res.endpoint, secret: res.secret };
			} else {
				open = false;
				oncreated(res.endpoint, null);
			}
		} catch (err) {
			formError = errorMessage(err);
		} finally {
			busy = false;
		}
	}

	function finish() {
		const result = created;
		created = null;
		open = false;
		if (result) oncreated(result.endpoint, result.secret);
	}

	function cancel() {
		if (busy) return;
		created = null;
		open = false;
		onclose();
	}
</script>

<Dialog
	bind:open
	title={created ? 'Endpoint created' : 'New endpoint'}
	description={created ? undefined : 'An endpoint gives you a URL that accepts any HTTP request.'}
	size="lg"
	{busy}
	onclose={cancel}
>
	{#if created}
		<Alert tone="success" title="Endpoint created">
			{created.endpoint.name} is live at its ingress URL.
		</Alert>
		<div class="field">
			<span class="field-label">Ingress URL</span>
			<div class="url-row">
				<UrlText value={created.endpoint.ingress_url} />
				<CopyButton value={created.endpoint.ingress_url} label="Copy ingress URL" />
			</div>
		</div>
		{#if created.secret}
			<SecretReveal
				title="Save your signing secret"
				valueLabel="Signing secret"
				value={created.secret}
				warning="Copy this signing secret now. It won't be shown again. Use it to sign requests for {presetLabel(
					created.endpoint.verification_preset
				)} verification."
			/>
		{/if}
	{:else}
		{#if formError}
			<Alert tone="danger">{formError}</Alert>
		{/if}
		<Input
			id="new-ep-name"
			label="Name"
			placeholder="e.g. Stripe production"
			autocomplete="off"
			value={name}
			error={nameError}
			oninput={(e) => onNameInput(e.currentTarget.value)}
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					void create();
				}
			}}
		/>
		<Field
			label="Request verification"
			for="new-ep-preset"
			hint={preset !== 'none'
				? 'A signing secret is generated and shown once after creation.'
				: 'Requests are stored without signature verification.'}
		>
			<select id="new-ep-preset" class="select" bind:value={preset}>
				<option value="none">{presetLabel('none')}</option>
				<option value="posthook">{presetLabel('posthook')}</option>
				<option value="github">{presetLabel('github')}</option>
				<option value="stripe">{presetLabel('stripe')}</option>
			</select>
		</Field>
	{/if}
	{#snippet footer()}
		{#if created}
			<Button variant="primary" onclick={finish}>Done</Button>
		{:else}
			<Button variant="secondary" onclick={cancel} disabled={busy}>Cancel</Button>
			<Button variant="primary" {busy} busyLabel="Creating…" onclick={create}>
				Create endpoint
			</Button>
		{/if}
	{/snippet}
</Dialog>
