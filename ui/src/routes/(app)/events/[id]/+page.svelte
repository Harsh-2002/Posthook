<script lang="ts">
	import { page } from '$app/state';
	import { safeNext } from '#lib/format.ts';
	import EventInspector from '#lib/components/EventInspector.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('Event');

	let id = $derived(page.params.id ?? '');
	let backHref = $derived(safeNext(page.url.searchParams.get('back')));
	let backSection = $derived.by(() => {
		const path = backHref.split(/[?#]/, 1)[0];
		if (path === '/endpoints' || path.startsWith('/endpoints/')) return 'Endpoints';
		if (path === '/deliveries' || path.startsWith('/deliveries/')) return 'Deliveries';
		if (path === '/dead-letters') return 'Dead letters';
		if (path === '/destinations' || path.startsWith('/destinations/')) return 'Destinations';
		return 'Overview';
	});
</script>

<div class="page page-narrow">
	<div class="stack-sm">
		<nav class="crumbs" aria-label="Breadcrumb">
			<ol class="row crumb-list">
				<li class="row crumb-item">
					<a class="crumb-link" href={backHref}>{backSection}</a>
					<span class="crumb-sep" aria-hidden="true">
						<Icon name="chevron-right" size={13} />
					</span>
					<span class="crumb-current" aria-current="page">Event</span>
				</li>
			</ol>
		</nav>
		{#key id}
			<EventInspector eventId={id} {backHref} />
		{/key}
	</div>
</div>

<style>
	.crumbs {
		font-size: var(--text-sm);
		line-height: var(--leading-sm);
	}

	.crumb-list,
	.crumb-item {
		gap: var(--space-1);
	}

	.crumb-sep {
		display: inline-flex;
		color: var(--color-ink-soft);
	}

	.crumb-link {
		color: var(--color-ink-soft);
		text-decoration: none;
	}

	.crumb-link:hover {
		color: var(--color-ink);
		text-decoration: underline;
	}

	.crumb-current {
		color: var(--color-ink-soft);
	}
</style>
