<script lang="ts">
	import { prefs } from '../stores/prefs.svelte.ts';
	import type { ThemePref } from '../types.ts';

	interface Props {
		name?: string;
		/** "seg" renders a segmented radio group; "stack" renders stacked radio rows. */
		layout?: 'seg' | 'stack';
	}
	let { name = 'theme', layout = 'seg' }: Props = $props();
	const uid = $props.id();
	const options: { value: ThemePref; label: string }[] = [
		{ value: 'system', label: 'System' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	];
</script>

{#if layout === 'seg'}
	<div class="seg" role="radiogroup" aria-label="Theme">
		{#each options as opt (opt.value)}
			<label>
				<input
					type="radio"
					name="{name}-{uid}"
					value={opt.value}
					checked={prefs.theme === opt.value}
					onchange={() => prefs.setTheme(opt.value)}
				/>
				{opt.label}
			</label>
		{/each}
	</div>
{:else}
	<div class="stack-sm" role="radiogroup" aria-label="Theme">
		{#each options as opt (opt.value)}
			<label class="check-row">
				<input
					type="radio"
					name="{name}-{uid}"
					value={opt.value}
					checked={prefs.theme === opt.value}
					onchange={() => prefs.setTheme(opt.value)}
				/>
				<span>{opt.label}</span>
			</label>
		{/each}
	</div>
{/if}
