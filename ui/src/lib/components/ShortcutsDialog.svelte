<script lang="ts">
	import Dialog from './Dialog.svelte';

	interface Props {
		open: boolean;
		onclose: () => void;
	}
	let { open = $bindable(), onclose }: Props = $props();

	const global: [string, string][] = [
		['Ctrl / ⌘ + K', 'Open the command palette'],
		['Tab / Shift + Tab', 'Move focus forward or back'],
		['Escape', 'Close a dialog, menu, or sheet']
	];
	const list: [string, string][] = [
		['j / k', 'Move to the next or previous row'],
		['Enter', 'Open the focused row'],
		['x', 'Select or deselect the focused row (events, dead letters)'],
		['r', 'Replay the focused event or retry the focused dead letter'],
		['Escape', 'Clear selection or leave the bulk bar']
	];
	const viewer: [string, string][] = [
		['Arrow keys', 'Move between tabs in the event inspector'],
		['Home / End', 'Jump to the first or last tab'],
		['Ctrl / ⌘ + F', 'Find text in a focused payload viewer']
	];
</script>

<Dialog bind:open title="Keyboard shortcuts" size="md" {onclose}>
	<p class="field-hint">
		List shortcuts work while focus is inside a list. Turn them off in Settings → Appearance.
	</p>
	{#each [{ title: 'Global', rows: global }, { title: 'Lists', rows: list }, { title: 'Inspector and viewers', rows: viewer }] as section (section.title)}
		<section class="stack-sm">
			<h3 class="section-title">{section.title}</h3>
			<table class="shortcut-table">
				<tbody>
					{#each section.rows as [keys, desc] (keys)}
						<tr>
							<th scope="row"><kbd>{keys}</kbd></th>
							<td>{desc}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/each}
</Dialog>

<style>
	.shortcut-table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}

	.shortcut-table th {
		text-align: left;
		font-weight: var(--weight-medium);
		padding: var(--space-2) var(--space-3) var(--space-2) 0;
		white-space: nowrap;
		width: 1%;
	}

	.shortcut-table td {
		padding: var(--space-2) 0;
		color: var(--color-ink-soft);
		overflow-wrap: anywhere;
	}

	.shortcut-table tr + tr th,
	.shortcut-table tr + tr td {
		border-top: 1px solid var(--color-hairline);
	}

	.shortcut-table kbd {
		height: auto;
		padding: var(--space-half) var(--space-2);
	}
</style>
