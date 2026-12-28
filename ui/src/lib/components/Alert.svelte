<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Props {
		tone?: 'info' | 'success' | 'warning' | 'danger';
		title?: string;
		/** role defaults: danger -> alert, others -> status */
		role?: 'alert' | 'status' | 'none';
		children?: Snippet;
		actions?: Snippet;
	}
	let { tone = 'info', title, role, children, actions }: Props = $props();
	let icon = $derived(
		tone === 'success'
			? 'check-circle'
			: tone === 'warning'
				? 'alert'
				: tone === 'danger'
					? 'alert-circle'
					: 'info'
	);
	let resolvedRole = $derived(
		role === 'none' ? undefined : (role ?? (tone === 'danger' ? 'alert' : 'status'))
	);
</script>

<div class="alert alert-{tone}" role={resolvedRole}>
	<span class="alert-icon"><Icon name={icon} size={18} /></span>
	<div class="alert-body">
		{#if title}<span class="alert-title">{title}</span>{/if}
		{#if children}<div>{@render children()}</div>{/if}
		{#if actions}<div class="alert-actions">{@render actions()}</div>{/if}
	</div>
</div>

<style>
	.alert-icon {
		display: inline-flex;
	}
</style>
