<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Props {
		variant?: 'primary' | 'secondary' | 'ghost' | 'quiet-danger' | 'danger';
		size?: 'sm' | 'md' | 'lg';
		type?: 'button' | 'submit' | 'reset';
		busy?: boolean;
		busyLabel?: string;
		disabled?: boolean;
		block?: boolean;
		href?: string;
		title?: string;
		ariaLabel?: string;
		ariaHaspopup?: 'dialog' | 'menu' | 'listbox';
		ariaExpanded?: boolean;
		ariaPressed?: boolean;
		ariaControls?: string;
		ariaCurrent?: 'page' | 'step' | 'location' | undefined;
		onclick?: (event: MouseEvent) => void;
		children: Snippet;
		class?: string;
	}
	let {
		variant = 'secondary',
		size = 'md',
		type = 'button',
		busy = false,
		busyLabel = 'Working…',
		disabled = false,
		block = false,
		href,
		title,
		ariaLabel,
		ariaHaspopup,
		ariaExpanded,
		ariaPressed,
		ariaControls,
		ariaCurrent,
		onclick,
		children,
		class: className = ''
	}: Props = $props();

	let classes = $derived(
		[
			'btn',
			`btn-${variant}`,
			size !== 'md' ? `btn-${size}` : '',
			block ? 'btn-block' : '',
			className
		]
			.filter(Boolean)
			.join(' ')
	);
</script>

{#if href && !disabled && !busy}
	<a class={classes} {href} {title} aria-label={ariaLabel} aria-current={ariaCurrent} {onclick}>
		{@render children()}
	</a>
{:else}
	<button
		class={classes}
		{type}
		{title}
		aria-label={ariaLabel}
		aria-haspopup={ariaHaspopup}
		aria-expanded={ariaExpanded}
		aria-pressed={ariaPressed}
		aria-controls={ariaControls}
		aria-current={ariaCurrent}
		aria-disabled={disabled || busy ? 'true' : undefined}
		aria-busy={busy ? 'true' : undefined}
		onclick={(event) => {
			if (disabled || busy) {
				event.preventDefault();
				return;
			}
			onclick?.(event);
		}}
	>
		{#if busy}
			<Icon name="refresh" size={16} class="spin" />
			{busyLabel}
		{:else}
			{@render children()}
		{/if}
	</button>
{/if}

<style>
	.spin {
		animation: spin 0.9s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}
</style>
