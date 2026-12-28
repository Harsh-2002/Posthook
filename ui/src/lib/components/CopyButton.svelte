<script lang="ts">
	import { copyText } from '../download.ts';
	import Icon from './Icon.svelte';

	interface Props {
		value: string;
		/** Visible label; when omitted the button is icon-only and uses `label` as aria-label. */
		text?: string;
		label?: string;
		size?: number;
		class?: string;
	}
	let { value, text, label, size = 16, class: className = '' }: Props = $props();
	let state = $state<'idle' | 'copied' | 'failed'>('idle');
	let timer: ReturnType<typeof setTimeout> | null = null;

	async function handleCopy(event: MouseEvent) {
		event.preventDefault();
		event.stopPropagation();
		const ok = await copyText(value);
		state = ok ? 'copied' : 'failed';
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => (state = 'idle'), 2000);
	}

	$effect(() => () => {
		if (timer) clearTimeout(timer);
	});
</script>

{#if text}
	<button
		type="button"
		class="btn btn-secondary btn-sm {className}"
		onclick={handleCopy}
		aria-label={label ?? `Copy ${text}`}
	>
		<Icon name={state === 'copied' ? 'check' : 'copy'} size={14} />
		<span>{state === 'copied' ? 'Copied' : state === 'failed' ? 'Press Ctrl+C' : text}</span>
	</button>
{:else}
	<button
		type="button"
		class="btn btn-ghost btn-icon btn-sm copy-icon {className}"
		onclick={handleCopy}
		aria-label={label ?? 'Copy'}
		title={state === 'copied'
			? 'Copied'
			: state === 'failed'
				? 'Copy failed — select and press Ctrl+C'
				: (label ?? 'Copy')}
	>
		<Icon name={state === 'copied' ? 'check' : 'copy'} {size} />
		<span class="sr-only" aria-live="polite">
			{state === 'copied'
				? 'Copied'
				: state === 'failed'
					? 'Copy failed. Select the text and press Ctrl+C.'
					: ''}
		</span>
	</button>
{/if}

<style>
	.copy-icon {
		color: var(--color-ink-soft);
	}

	@media (hover: hover) and (pointer: fine) {
		.copy-icon:hover {
			color: var(--color-ink);
		}
	}
</style>
