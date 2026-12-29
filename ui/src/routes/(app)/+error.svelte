<script lang="ts">
	import { page } from '$app/state';
	import { errorTitleFor } from '#lib/format.ts';
	import Button from '#lib/components/Button.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';

	let status = $derived(page.error?.status ?? 500);
	let title = $derived(errorTitleFor(status));
	let detail = $derived(
		status === 403
			? 'Ask the owner to check your access, or sign in with the owner account.'
			: status === 404
				? "That page doesn't exist, or it was moved."
				: 'Try again. If it keeps failing, check the PostHook server log.'
	);
</script>

<svelte:head><title>{title} · PostHook</title></svelte:head>

<div class="page">
	<div class="panel">
		<EmptyState icon={status === 404 ? 'search' : 'alert-circle'} {title} titleTag="h1" centered>
			{detail}
			{#snippet actions()}
				{#if status !== 403 && status !== 404}
					<Button variant="primary" onclick={() => window.location.reload()}>Try again</Button>
				{/if}
				<Button variant="secondary" href="/">Go to Overview</Button>
			{/snippet}
		</EmptyState>
	</div>
</div>
