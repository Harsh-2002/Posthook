<script lang="ts">
	import { api, errorMessage } from '../api/client.ts';
	import { pluralize } from '../format.ts';
	import type { BulkReplayResult } from '../types.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import Dialog from './Dialog.svelte';
	import Icon from './Icon.svelte';

	interface Props {
		open: boolean;
		eventIds: string[];
		onclose: () => void;
		onreplayed: (summary: {
			created: number;
			skipped: number;
			events: number;
			unmatched: number;
		}) => void;
	}
	let { open = $bindable(), eventIds, onclose, onreplayed }: Props = $props();

	let busy = $state(false);
	let error = $state<string | null>(null);
	let count = $derived(eventIds.length);

	async function confirm() {
		if (busy || count === 0) return;
		busy = true;
		error = null;
		try {
			const result: BulkReplayResult = await api.events.bulkReplay(eventIds);
			const unmatched = result.results.filter((r) => r.created === 0 && r.skipped > 0).length;
			onreplayed({
				created: result.created,
				skipped: result.skipped,
				events: eventIds.length,
				unmatched
			});
			onclose();
		} catch (err) {
			error = errorMessage(err);
		} finally {
			busy = false;
		}
	}
</script>

<Dialog
	bind:open
	title="Replay {pluralize(count, 'event')}?"
	description="Posthook queues new deliveries for each event using the routes enabled now. Original deliveries aren't changed."
	{onclose}
	{busy}
>
	{#if error}
		<Alert tone="danger">{error}</Alert>
	{/if}
	<p class="small muted">
		Selected: <span class="mono">{count}</span>
		{count === 1 ? 'event' : 'events'}. Each event is matched against its endpoint's currently
		enabled routes and filters.
	</p>
	{#snippet footer()}
		<Button variant="secondary" onclick={onclose} disabled={busy}>Cancel</Button>
		<Button
			variant="primary"
			{busy}
			busyLabel="Replaying…"
			disabled={count === 0}
			onclick={confirm}
		>
			<Icon name="rotate" size={16} /> Replay {count}
			{count === 1 ? 'event' : 'events'}
		</Button>
	{/snippet}
</Dialog>
