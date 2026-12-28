<script lang="ts">
	import Icon from './Icon.svelte';

	interface Props {
		id?: string;
		label?: string;
		hint?: string;
		error?: string | null;
		value?: string;
		autocomplete?: 'current-password' | 'new-password' | 'off';
		disabled?: boolean;
		required?: boolean;
		oninput?: (event: Event) => void;
		onblur?: (event: FocusEvent) => void;
	}
	let {
		id,
		label,
		hint,
		error = null,
		value = $bindable(''),
		autocomplete = 'current-password',
		disabled = false,
		required = false,
		oninput,
		onblur
	}: Props = $props();

	const uid = $props.id();
	let fieldId = $derived(id ?? `${uid}-password`);
	let shown = $state(false);
	let describedBy = $derived(
		[error ? `${fieldId}-error` : '', hint ? `${fieldId}-hint` : ''].filter(Boolean).join(' ') ||
			undefined
	);
</script>

<div class="field">
	{#if label}
		<label class="field-label" for={fieldId}>{label}</label>
	{/if}
	<div class="pw-wrap">
		<input
			id={fieldId}
			class="input"
			type={shown ? 'text' : 'password'}
			{autocomplete}
			{disabled}
			{required}
			bind:value
			{oninput}
			{onblur}
			aria-invalid={error ? 'true' : undefined}
			aria-describedby={describedBy}
		/>
		<button
			type="button"
			class="btn btn-ghost btn-icon btn-sm pw-toggle"
			aria-pressed={shown}
			aria-label={shown ? 'Hide password' : 'Show password'}
			aria-controls={fieldId}
			onclick={() => (shown = !shown)}
		>
			<Icon name={shown ? 'eye-off' : 'eye'} size={16} />
		</button>
	</div>
	{#if hint}
		<p class="field-hint" id="{fieldId}-hint">{hint}</p>
	{/if}
	{#if error}
		<p class="field-error" id="{fieldId}-error" role="alert">
			<Icon name="alert-circle" size={15} />
			<span>{error}</span>
		</p>
	{/if}
</div>

<style>
	.pw-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}

	.pw-wrap input {
		padding-right: 46px;
	}

	.pw-toggle {
		position: absolute;
		right: 4px;
		color: var(--color-ink-soft);
	}
</style>
