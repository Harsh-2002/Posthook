<script lang="ts">
	interface Props {
		size?: number;
		wordmark?: boolean;
		mono?: boolean;
		href?: string | null;
	}
	let { size = 24, wordmark = false, mono = false, href = null }: Props = $props();
</script>

{#snippet mark()}
	<svg
		viewBox="0 0 24 24"
		width={size}
		height={size}
		fill="none"
		xmlns="http://www.w3.org/2000/svg"
		role="img"
		aria-label="PostHook"
		class="mark"
	>
		<path d="M12 6V12" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" />
		<path
			d="M12 12C12 15.75 4.5 15.25 4.5 19.5"
			stroke="currentColor"
			stroke-width="2.25"
			stroke-linecap="round"
		/>
		<path
			d="M12 12C12 15.75 19.5 15.25 19.5 19.5"
			stroke="currentColor"
			stroke-width="2.25"
			stroke-linecap="round"
		/>
		<rect
			x="8.5"
			y="2"
			width="7"
			height="4"
			rx="1"
			fill={mono ? 'currentColor' : 'var(--color-accent)'}
		/>
		<rect x="2.25" y="19.5" width="4.5" height="2.5" rx="1" fill="currentColor" />
		<rect x="17.25" y="19.5" width="4.5" height="2.5" rx="1" fill="currentColor" />
	</svg>
{/snippet}

{#if href}
	<a class="brand" {href} aria-label="PostHook home">
		{@render mark()}
		{#if wordmark}<span class="wordmark" style="font-size: {Math.round(size * 0.8)}px">
				PostHook
			</span>{/if}
	</a>
{:else}
	<span class="brand">
		{@render mark()}
		{#if wordmark}<span class="wordmark" style="font-size: {Math.round(size * 0.8)}px">
				PostHook
			</span>{/if}
	</span>
{/if}

<style>
	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--color-ink);
		text-decoration: none;
		line-height: 1;
	}

	.mark {
		display: block;
		flex: 0 0 auto;
	}

	.wordmark {
		font-family: var(--font-ui);
		font-weight: var(--weight-semibold);
		letter-spacing: -0.02em;
		color: var(--color-ink);
	}

	@media (pointer: coarse) {
		.brand {
			min-height: var(--target-coarse);
		}
	}
</style>
