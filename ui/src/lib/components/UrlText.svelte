<script lang="ts">
	interface Props {
		value: string;
		mono?: boolean;
	}
	let { value, mono = true }: Props = $props();
	let segments = $derived(value.split('/'));
</script>

<code class={mono ? 'mono' : ''}>
	{#each segments as segment, i (i)}{#if i > 0}/<wbr />{/if}{segment}{/each}
</code>
