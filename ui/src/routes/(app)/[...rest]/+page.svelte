<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('Page not found');
</script>

<div class="page">
	<div class="panel">
		<EmptyState icon="search" title="Page not found" titleTag="h1" centered>
			That page doesn't exist, or it was moved.
			{#snippet actions()}
				<a class="btn btn-primary" href="/">Go to Overview</a>
			{/snippet}
		</EmptyState>
	</div>
</div>
