<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Props {
		icon?: string;
		title: string;
		titleTag?: 'p' | 'h1' | 'h2';
		children?: Snippet;
		actions?: Snippet;
		/** Center inside the parent (page-level 404/offline states). */
		centered?: boolean;
	}
	let {
		icon = 'inbox',
		title,
		titleTag = 'p',
		children,
		actions,
		centered = false
	}: Props = $props();
</script>

<div class="empty {centered ? 'centered' : ''}">
	<span class="empty-icon"><Icon name={icon} size={32} /></span>
	<svelte:element this={titleTag} class="empty-title">{title}</svelte:element>
	{#if children}<div class="empty-text">{@render children()}</div>{/if}
	{#if actions}<div class="empty-actions">{@render actions()}</div>{/if}
</div>

<style>
	.empty-icon {
		display: inline-flex;
	}

	.centered {
		margin: 0 auto;
		align-items: center;
		text-align: center;
		padding: var(--space-7) var(--space-4);
	}

	.centered :global(.empty-actions) {
		justify-content: center;
	}
</style>
