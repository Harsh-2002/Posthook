<script lang="ts">
	interface Props {
		method: string;
	}
	let { method }: Props = $props();
</script>

<span class="method-badge">{method.toUpperCase()}</span>
