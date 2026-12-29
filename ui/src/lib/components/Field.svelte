<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Props {
		label: string;
		for?: string;
		hint?: string;
		error?: string | null;
		optional?: boolean;
		children: Snippet;
	}
	let { label, for: htmlFor, hint, error, optional = false, children }: Props = $props();
</script>

<div class="field">
	<label class="field-label" for={htmlFor}>
		{label}{#if optional}<span class="muted optional-tag">(optional)</span>{/if}
	</label>
	{@render children()}
	{#if hint}
		<p class="field-hint" id={htmlFor ? `${htmlFor}-hint` : undefined}>{hint}</p>
	{/if}
	{#if error}
		<p class="field-error" id={htmlFor ? `${htmlFor}-error` : undefined} role="alert">
			<Icon name="alert-circle" size={16} />
			<span>{error}</span>
		</p>
	{/if}
</div>

<style>
	.optional-tag {
		margin-left: 0.35em;
		font-weight: var(--weight-regular);
	}

	.field-error :global(svg) {
		flex: 0 0 auto;
		margin-top: var(--space-half);
	}

	.field-error span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
</style>
