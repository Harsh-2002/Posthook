<script lang="ts">
	import { toasts } from '../stores/toasts.svelte.ts';
	import Icon from './Icon.svelte';
</script>

<div class="toast-region" aria-live="polite" aria-atomic="false">
	{#each toasts.items as toast (toast.id)}
		<div class="toast" role="status">
			<span class="toast-icon {toast.tone === 'success' ? 'ok' : 'neutral'}">
				<Icon name={toast.tone === 'success' ? 'check-circle' : 'info'} size={18} />
			</span>
			<span class="grow">{toast.message}</span>
			<button
				type="button"
				class="btn btn-ghost btn-icon btn-sm"
				aria-label="Dismiss notification"
				onclick={() => toasts.dismiss(toast.id)}
			>
				<Icon name="close" size={16} />
			</button>
		</div>
	{/each}
</div>

<style>
	.toast-icon {
		display: inline-flex;
		flex: 0 0 auto;
		margin-top: var(--space-half);
	}

	.ok {
		color: var(--color-success);
	}

	.neutral {
		color: var(--color-info);
	}
</style>
