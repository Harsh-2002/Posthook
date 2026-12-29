<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Crumb {
		label: string;
		href?: string;
	}

	interface Props {
		title: string;
		description?: string;
		crumbs?: Crumb[];
		actions?: Snippet;
		/** Hide the H1 visually (e.g. inspector uses its own heading). */
		titleHidden?: boolean;
		meta?: Snippet;
	}
	let { title, description, crumbs = [], actions, titleHidden = false, meta }: Props = $props();
</script>

<header class="page-header">
	{#if crumbs.length > 0}
		<nav class="crumbs" aria-label="Breadcrumb">
			<ol class="row crumb-list">
				{#each crumbs as crumb, i (i)}
					<li class="row crumb-item">
						{#if i > 0}<span class="crumb-sep" aria-hidden="true">
								<Icon name="chevron-right" size={13} />
							</span>{/if}
						{#if crumb.href}
							<a class="crumb-link" href={crumb.href}>{crumb.label}</a>
						{:else}
							<span class="crumb-current" aria-current="page">{crumb.label}</span>
						{/if}
					</li>
				{/each}
			</ol>
		</nav>
	{/if}
	<div class="head-row">
		<div class="head-text">
			<h1 class="page-title {titleHidden ? 'sr-only' : ''}">{title}</h1>
			{#if description}<p class="page-desc">{description}</p>{/if}
			{#if meta}<div class="page-meta">{@render meta()}</div>{/if}
		</div>
		{#if actions}<div class="head-actions">{@render actions()}</div>{/if}
	</div>
</header>

<style>
	.page-header {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
	}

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

	.head-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-4);
		flex-wrap: wrap;
	}

	.head-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
		flex: 1 1 320px;
	}

	.page-title {
		overflow-wrap: anywhere;
	}

	.page-desc {
		color: var(--color-ink-soft);
		font-size: var(--text-sm);
		line-height: var(--leading-sm);
		max-width: var(--layout-measure);
	}

	.page-meta {
		margin-top: var(--space-1);
		min-width: 0;
	}

	.head-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		flex: 0 0 auto;
		max-width: 100%;
		min-width: 0;
	}

	@media (max-width: 767px) {
		.head-text {
			flex-basis: 100%;
		}

		.head-actions {
			flex: 1 1 100%;
		}
	}

	@media (max-width: 479px) {
		.head-actions {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.head-actions :global(.btn) {
			width: 100%;
			white-space: normal;
			text-align: center;
			min-height: var(--target-coarse);
			padding-block: var(--space-1);
		}

		.head-actions :global(.btn:first-child:nth-last-child(3)),
		.head-actions :global(.btn:only-child) {
			grid-column: 1 / -1;
		}
	}
</style>
