<script lang="ts">
	import CopyButton from './CopyButton.svelte';
	import Alert from './Alert.svelte';

	interface Props {
		title?: string;
		/** Label above the secret value, e.g. "Signing secret" or "API key". */
		valueLabel: string;
		value: string;
		warning?: string;
	}
	let {
		title = 'Copy this now',
		valueLabel,
		value,
		warning = "Copy this now. It won't be shown again."
	}: Props = $props();
</script>

<div class="reveal stack">
	<Alert tone="warning" {title}>{warning}</Alert>
	<div class="field">
		<span class="field-label">{valueLabel}</span>
		<div class="url-row reveal-value">
			<code class="secret-value">{value}</code>
			<CopyButton {value} label={`Copy ${valueLabel.toLowerCase()}`} />
		</div>
	</div>
</div>

<style>
	.reveal {
		gap: var(--space-3);
	}

	.secret-value {
		white-space: nowrap;
		overflow-x: auto;
		overflow-wrap: normal;
		word-break: normal;
		scrollbar-width: none;
		-ms-overflow-style: none;
	}

	.secret-value::-webkit-scrollbar {
		display: none;
		width: 0;
		height: 0;
	}
</style>
