<script lang="ts">
	import { deliveryStatusMeta } from '../format.ts';
	import type { DeliveryStatus } from '../types.ts';
	import Icon from './Icon.svelte';

	interface Props {
		status: DeliveryStatus;
		used?: number;
		max?: number;
		/** Optional override label. */
		label?: string;
	}
	let { status, used, max, label }: Props = $props();
	let meta = $derived(
		deliveryStatusMeta(status, { automatic_attempts_used: used, max_attempts: max })
	);
</script>

<span class="chip chip-{meta.tone} chip-status">
	<Icon name={meta.icon} size={13} />
	<span>{label ?? meta.label}</span>
</span>
