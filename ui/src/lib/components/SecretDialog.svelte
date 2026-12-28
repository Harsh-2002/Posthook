<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import Dialog from './Dialog.svelte';
	import SecretReveal from './SecretReveal.svelte';

	interface Props {
		open: boolean;
		title: string;
		valueLabel: string;
		value: string;
		warning?: string;
		onclose: () => void;
		children?: Snippet;
	}
	let {
		open = $bindable(),
		title,
		valueLabel,
		value,
		warning,
		onclose,
		children
	}: Props = $props();
</script>

<Dialog bind:open {title} {onclose} size="md">
	<SecretReveal {title} {valueLabel} {value} {warning} />
	{#if children}{@render children()}{/if}
	{#snippet footer()}
		<Button variant="primary" onclick={onclose}>Done</Button>
	{/snippet}
</Dialog>
