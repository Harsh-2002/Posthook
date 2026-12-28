<script lang="ts">
	import type { FullAutoFill } from 'svelte/elements';
	import Field from './Field.svelte';

	interface Props {
		id?: string;
		label?: string;
		hint?: string;
		error?: string | null;
		optional?: boolean;
		value?: string;
		mono?: boolean;
		type?: 'text' | 'password' | 'email' | 'url' | 'number' | 'search';
		placeholder?: string;
		autocomplete?: FullAutoFill;
		inputmode?: 'text' | 'numeric' | 'decimal' | 'url' | 'search' | 'email';
		min?: number;
		max?: number;
		step?: number;
		disabled?: boolean;
		required?: boolean;
		spellcheck?: boolean;
		prefix?: string;
		suffix?: string;
		name?: string;
		oninput?: (event: Event & { currentTarget: HTMLInputElement }) => void;
		onblur?: (event: FocusEvent & { currentTarget: HTMLInputElement }) => void;
		onkeydown?: (event: KeyboardEvent & { currentTarget: HTMLInputElement }) => void;
	}
	let {
		id,
		label,
		hint,
		error = null,
		optional = false,
		value = $bindable(''),
		mono = false,
		type = 'text',
		placeholder,
		autocomplete,
		inputmode,
		min,
		max,
		step,
		disabled = false,
		required = false,
		spellcheck,
		prefix,
		suffix,
		name,
		oninput,
		onblur,
		onkeydown
	}: Props = $props();

	const uid = $props.id();
	let fieldId = $derived(id ?? `${uid}-input`);
	let describedBy = $derived(
		[error ? `${fieldId}-error` : '', hint ? `${fieldId}-hint` : ''].filter(Boolean).join(' ') ||
			undefined
	);
</script>

{#snippet control()}
	{#if prefix || suffix}
		<div class="input-affix">
			{#if prefix}<span class="affix affix-prefix">{prefix}</span>{/if}
			<input
				id={fieldId}
				class="input {mono ? 'input-mono' : ''}{prefix ? ' has-prefix' : ''}{suffix
					? ' has-suffix'
					: ''}"
				{type}
				{name}
				{placeholder}
				{autocomplete}
				{inputmode}
				{min}
				{max}
				{step}
				{disabled}
				{required}
				{spellcheck}
				bind:value
				{oninput}
				{onblur}
				{onkeydown}
				aria-invalid={error ? 'true' : undefined}
				aria-describedby={describedBy}
			/>
			{#if suffix}<span class="affix affix-suffix">{suffix}</span>{/if}
		</div>
	{:else}
		<input
			id={fieldId}
			class="input {mono ? 'input-mono' : ''}"
			{type}
			{name}
			{placeholder}
			{autocomplete}
			{inputmode}
			{min}
			{max}
			{step}
			{disabled}
			{required}
			{spellcheck}
			bind:value
			{oninput}
			{onblur}
			{onkeydown}
			aria-invalid={error ? 'true' : undefined}
			aria-describedby={describedBy}
		/>
	{/if}
{/snippet}

{#if label}
	<Field {label} for={fieldId} {hint} {error} {optional}>
		{@render control()}
	</Field>
{:else}
	{@render control()}
{/if}
