<script lang="ts">
	import { formatAbsolute, formatClock, formatRelative } from '../format.ts';
	import { prefs } from '../stores/prefs.svelte.ts';

	interface Props {
		ms: number | null | undefined;
		/** "relative" shows "12s ago" with the absolute value in title; "absolute" shows the full timestamp. */
		mode?: 'relative' | 'absolute' | 'clock';
		zone?: boolean;
		millis?: boolean;
		fallback?: string;
		class?: string;
	}
	let {
		ms,
		mode = 'relative',
		zone = false,
		millis = false,
		fallback = '—',
		class: className = ''
	}: Props = $props();

	let now = $state(Date.now());
	let display = $derived(prefs.timestampDisplay);

	$effect(() => {
		if (mode !== 'relative' || ms === null || ms === undefined) return;
		const id = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(id);
	});

	let relative = $derived(ms === null || ms === undefined ? fallback : formatRelative(ms, now));
	let absolute = $derived(
		ms === null || ms === undefined
			? ''
			: formatAbsolute(ms, display, { zone: zone || mode === 'absolute', millis })
	);
	let iso = $derived(ms === null || ms === undefined ? undefined : new Date(ms).toISOString());
</script>

{#if ms === null || ms === undefined}
	<span class={className}>{fallback}</span>
{:else if mode === 'relative'}
	<time datetime={iso} title={absolute} class="num {className}">{relative}</time>
{:else if mode === 'clock'}
	<time datetime={iso} title={absolute} class="mono num {className}">
		{ms === null || ms === undefined ? fallback : formatClock(ms, display)}
	</time>
{:else}
	<time datetime={iso} class="mono num {className}">{absolute}</time>
{/if}
