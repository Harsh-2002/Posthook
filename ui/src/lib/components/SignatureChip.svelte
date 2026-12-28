<script lang="ts">
	import { signatureMeta } from '../format.ts';
	import type { SignatureState } from '../types.ts';
	import Icon from './Icon.svelte';

	interface Props {
		state: SignatureState;
		compact?: boolean;
	}
	let { state, compact = false }: Props = $props();
	let meta = $derived(signatureMeta(state));
</script>

<span class="chip chip-{meta.tone} chip-status" title={meta.label}>
	<Icon name={meta.icon} size={13} />
	<span>{compact && state === 'invalid' ? 'Invalid' : meta.label}</span>
</span>
