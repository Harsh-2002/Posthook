<script lang="ts">
	import type { Snippet } from 'svelte';
	import { errorMessage } from '../api/client.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import Dialog from './Dialog.svelte';
	import Icon from './Icon.svelte';

	interface Props {
		open: boolean;
		title: string;
		body: string;
		confirmLabel: string;
		busyLabel?: string;
		cancelLabel?: string;
		tone?: 'danger' | 'primary';
		/** When set, the user must type this exact value before confirming. */
		typedTarget?: string | null;
		typedLabel?: string;
		busy?: boolean;
		error?: string | null;
		details?: Snippet;
		onconfirm: () => Promise<void> | void;
		onclose: () => void;
	}
	let {
		open = $bindable(),
		title,
		body,
		confirmLabel,
		busyLabel,
		cancelLabel = 'Cancel',
		tone = 'danger',
		typedTarget = null,
		typedLabel,
		busy = false,
		error = null,
		details,
		onconfirm,
		onclose
	}: Props = $props();

	const uid = $props.id();
	let typed = $state('');
	let localBusy = $state(false);
	let localError = $state<string | null>(null);
	let isBusy = $derived(busy || localBusy);
	let shownError = $derived(error ?? localError);
	let matches = $derived(!typedTarget || typed === typedTarget);

	$effect(() => {
		if (open) {
			typed = '';
			localError = null;
			localBusy = false;
		}
	});

	async function confirm() {
		if (isBusy || !matches) return;
		localBusy = true;
		localError = null;
		try {
			await onconfirm();
		} catch (err) {
			localError = errorMessage(err);
		} finally {
			localBusy = false;
		}
	}

	function close() {
		if (isBusy) return;
		onclose();
	}
</script>

<Dialog
	bind:open
	{title}
	size="sm"
	role="alertdialog"
	busy={isBusy}
	onclose={() => {
		if (!isBusy) onclose();
	}}
>
	<p class="confirm-body">{body}</p>
	{#if shownError}
		<Alert tone="danger">{shownError}</Alert>
	{/if}
	{#if details}{@render details()}{/if}
	{#if typedTarget}
		<div class="field">
			<label class="field-label" for="{uid}-typed">
				{typedLabel ?? `Type ${typedTarget} to confirm`}
			</label>
			<input
				id="{uid}-typed"
				class="input input-mono"
				autocomplete="off"
				spellcheck="false"
				bind:value={typed}
				aria-invalid={typed.length > 0 && !matches ? 'true' : undefined}
				aria-describedby={typed.length > 0 && !matches ? `${uid}-typed-hint` : undefined}
			/>
			{#if typed.length > 0 && !matches}
				<p class="field-error" id="{uid}-typed-hint">
					<Icon name="alert-circle" size={16} />
					<span>That doesn't match {typedTarget} yet.</span>
				</p>
			{/if}
		</div>
	{/if}
	{#snippet footer()}
		<Button variant="secondary" onclick={close} disabled={isBusy}>
			{#if !typedTarget}{cancelLabel}{:else}Cancel{/if}
		</Button>
		<Button
			variant={tone === 'danger' ? 'danger' : 'primary'}
			busy={isBusy}
			busyLabel={busyLabel ?? 'Working…'}
			disabled={!matches}
			onclick={confirm}
		>
			{confirmLabel}
		</Button>
	{/snippet}
</Dialog>

<style>
	.confirm-body {
		margin: 0;
		color: var(--color-ink-soft);
		font-size: var(--text-sm);
		line-height: var(--leading-sm);
		overflow-wrap: anywhere;
	}
</style>
