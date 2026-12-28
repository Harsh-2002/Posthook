<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Props {
		open: boolean;
		title: string;
		description?: string;
		size?: 'sm' | 'md' | 'lg';
		role?: 'dialog' | 'alertdialog';
		busy?: boolean;
		sheetMobile?: boolean;
		onclose: () => void;
		children: Snippet;
		footer?: Snippet;
		headExtra?: Snippet;
	}
	let {
		open = $bindable(),
		title,
		description,
		size = 'md',
		role = 'dialog',
		busy = false,
		sheetMobile = true,
		onclose,
		children,
		footer,
		headExtra
	}: Props = $props();

	const uid = $props.id();
	let dialogEl: HTMLDialogElement | undefined;
	let wasOpen = false;

	$effect(() => {
		const el = dialogEl;
		if (!el) return;
		if (open && !el.open) {
			el.showModal();
			document.documentElement.classList.add('modal-open');
			wasOpen = true;
		} else if (!open && el.open) {
			el.close();
		}
	});

	$effect(() => () => {
		if (dialogEl?.open) dialogEl.close();
		document.documentElement.classList.remove('modal-open');
	});

	function requestClose() {
		if (busy) return;
		open = false;
		onclose();
	}

	function handleCancel(event: Event) {
		event.preventDefault();
		if (busy) return;
		requestClose();
	}

	function handleClose() {
		document.documentElement.classList.remove('modal-open');
		if (wasOpen) {
			wasOpen = false;
			if (open) {
				open = false;
				onclose();
			}
		}
	}

	function handleClick(event: MouseEvent) {
		if (event.target !== dialogEl) return;
		const rect = dialogEl.getBoundingClientRect();
		const inside =
			event.clientX >= rect.left &&
			event.clientX <= rect.right &&
			event.clientY >= rect.top &&
			event.clientY <= rect.bottom;
		if (!inside) requestClose();
	}

	let widthVar = $derived(size === 'sm' ? '400px' : size === 'lg' ? '720px' : '560px');
</script>

<dialog
	bind:this={dialogEl}
	class="pdialog {sheetMobile ? 'sheet-mobile' : ''}"
	style="--dialog-width: {widthVar}"
	aria-labelledby="{uid}-title"
	aria-describedby={description ? `${uid}-desc` : undefined}
	{role}
	oncancel={handleCancel}
	onclose={handleClose}
	onclick={handleClick}
>
	<div class="dialog-head">
		<div class="grow">
			<h2 class="dialog-title" id="{uid}-title">{title}</h2>
			{#if description}
				<p class="dialog-desc" id="{uid}-desc">{description}</p>
			{/if}
			{#if headExtra}{@render headExtra()}{/if}
		</div>
		{#if !busy}
			<button
				type="button"
				class="btn btn-ghost btn-icon btn-sm"
				aria-label="Close dialog"
				onclick={requestClose}
			>
				<Icon name="close" size={18} />
			</button>
		{/if}
	</div>
	<div class="dialog-body">
		{@render children()}
	</div>
	{#if footer}
		<footer class="dialog-foot">
			{@render footer()}
		</footer>
	{/if}
</dialog>
