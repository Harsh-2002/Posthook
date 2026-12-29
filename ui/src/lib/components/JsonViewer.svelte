<script lang="ts">
	import type { Snippet } from 'svelte';
	import {
		MAX_HEX_PREVIEW,
		MAX_TEXT_PREVIEW,
		hexDump,
		tokenizeJson,
		truncateText,
		tryPrettyJson
	} from '../json.ts';
	import { copyText, downloadBlob, sanitizeFilename } from '../download.ts';
	import { formatBytes } from '../format.ts';
	import Icon from './Icon.svelte';

	interface Props {
		label?: string;
		text?: string | null;
		base64?: string | null;
		fullSize: number;
		contentType?: string;
		compact?: boolean;
		/** Same-origin URL returning the full raw body bytes (event raw body endpoint). */
		downloadUrl?: string | null;
		/** Base filename without extension, e.g. "body-evt_123". */
		filenameBase?: string;
		showDownload?: boolean;
		hint?: string;
		actions?: Snippet;
	}
	let {
		label = 'Request body',
		text = null,
		base64 = null,
		fullSize,
		contentType = '',
		compact = false,
		downloadUrl = null,
		filenameBase = 'body',
		showDownload = true,
		hint,
		actions
	}: Props = $props();

	let copyState = $state<'idle' | 'copied' | 'failed'>('idle');
	let view = $state<'pretty' | 'raw' | 'hex'>('raw');
	let wrap = $state(true);
	let lastKey = '';

	interface Decoded {
		kind: 'empty' | 'text' | 'binary';
		text: string | null;
		bytes: Uint8Array | null;
	}

	function decodeBase64(b64: string): Uint8Array {
		const bin = atob(b64);
		const out = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
		return out;
	}

	let decoded: Decoded = $derived.by(() => {
		if (base64) {
			let bytes: Uint8Array;
			try {
				bytes = decodeBase64(base64);
			} catch {
				return { kind: 'text', text: '', bytes: null };
			}
			const ct = contentType.toLowerCase();
			const textual = ct.startsWith('text/') || ct.includes('json') || ct.includes('xml');
			if (!textual) {
				let control = 0;
				const sample = bytes.subarray(0, 1024);
				let binary = false;
				for (const b of sample) {
					if (b === 0) binary = true;
					else if (b < 9 || (b > 13 && b < 32)) control++;
				}
				if (binary || control > sample.length * 0.1) {
					return { kind: 'binary', text: null, bytes };
				}
			}
			try {
				const str = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
				return { kind: 'text', text: str, bytes: null };
			} catch {
				return { kind: 'binary', text: null, bytes };
			}
		}
		if ((fullSize ?? 0) === 0 && !text) return { kind: 'empty', text: '', bytes: null };
		return { kind: 'text', text: text ?? '', bytes: null };
	});

	let isJsonType = $derived(
		contentType.toLowerCase().includes('json') || contentType.toLowerCase().includes('+json')
	);
	let preview = $derived(
		decoded.kind === 'text' ? truncateText(decoded.text ?? '', MAX_TEXT_PREVIEW) : null
	);
	let pretty = $derived.by(() => {
		if (decoded.kind !== 'text' || !preview) return { ok: false as const };
		return tryPrettyJson(decoded.text ?? '');
	});
	let isTruncated = $derived(preview?.truncated ?? false);
	let prettyText = $derived.by(() => {
		if (!pretty.ok) return '';
		// Apply the preview cap to the pretty output as well.
		const source = (decoded.text ?? '').slice(0, MAX_TEXT_PREVIEW);
		const parsed = tryPrettyJson(source);
		return parsed.ok ? parsed.pretty : pretty.pretty;
	});
	let tokens = $derived(view === 'pretty' && pretty.ok ? tokenizeJson(prettyText) : []);
	let hexText = $derived(
		decoded.kind === 'binary' && decoded.bytes ? hexDump(decoded.bytes, MAX_HEX_PREVIEW) : ''
	);
	let hexTruncated = $derived((fullSize ?? 0) > MAX_HEX_PREVIEW);
	let rawTruncated = $derived(
		isTruncated && decoded.text !== null && decoded.text.length > MAX_TEXT_PREVIEW
	);
	let prettyTruncated = $derived(
		decoded.text !== null &&
			pretty.ok &&
			(decoded.text.length > MAX_TEXT_PREVIEW || prettyText.length > MAX_TEXT_PREVIEW)
	);

	$effect(() => {
		const key = `${base64 ? base64.length : 0}:${(decoded.text ?? '').length}:${decoded.kind}`;
		if (key === lastKey) return;
		lastKey = key;
		if (decoded.kind === 'binary') view = 'hex';
		else if (pretty.ok) view = 'pretty';
		else view = 'raw';
	});

	let ext = $derived.by(() => {
		const ct = contentType.toLowerCase();
		if (ct.includes('json')) return 'json';
		if (ct.includes('xml')) return 'xml';
		if (ct.includes('csv')) return 'csv';
		if (ct.includes('html')) return 'html';
		if (ct.startsWith('text/')) return 'txt';
		return decoded.kind === 'binary' ? 'bin' : 'txt';
	});

	let note = $derived.by(() => {
		if (decoded.kind === 'empty') return 'No body (0 bytes).';
		if (decoded.kind === 'binary') {
			const size = Math.max(fullSize ?? 0, decoded.bytes?.length ?? 0);
			if (hexTruncated) {
				return `Binary body (${formatBytes(size)}) — showing the first ${formatBytes(MAX_HEX_PREVIEW)} as hex.`;
			}
			return `Binary body (${formatBytes(size)}) — showing as hex.`;
		}
		const notes: string[] = [];
		if (isJsonType && !pretty.ok) notes.push("Body isn't valid JSON — showing raw text.");
		if (rawTruncated || prettyTruncated) {
			notes.push(
				`Payload is ${formatBytes(fullSize)} — showing the first ${formatBytes(MAX_TEXT_PREVIEW)}. Download the event for the full body.`
			);
		}
		return notes.join(' ');
	});

	async function handleCopy() {
		const value =
			decoded.kind === 'text'
				? (decoded.text ?? '')
				: decoded.kind === 'binary' && decoded.bytes
					? hexDump(decoded.bytes, decoded.bytes.length)
					: '';
		if (!value) return;
		const ok = await copyText(value);
		copyState = ok ? 'copied' : 'failed';
		setTimeout(() => (copyState = 'idle'), 2000);
	}

	let downloading = $state(false);
	let downloadError = $state<string | null>(null);

	async function handleDownload() {
		downloadError = null;
		const filename = `${sanitizeFilename(filenameBase)}.${ext}`;
		if (downloadUrl) {
			downloading = true;
			try {
				const res = await fetch(downloadUrl, { credentials: 'same-origin' });
				if (!res.ok) throw new Error('download failed');
				const blob = await res.blob();
				downloadBlob(filename, blob, blob.type || 'application/octet-stream');
			} catch {
				downloadError = "Couldn't download the body. Try again.";
			} finally {
				downloading = false;
			}
			return;
		}
		if (decoded.kind === 'binary' && decoded.bytes) {
			downloadBlob(filename, decoded.bytes.slice());
		} else {
			downloadBlob(filename, decoded.text ?? '', contentType || 'text/plain;charset=utf-8');
		}
	}

	let hasBody = $derived(decoded.kind !== 'empty');
</script>

<div class="viewer stack-sm">
	<div class="viewer-bar">
		<div class="row">
			{#if decoded.kind === 'text'}
				<div class="seg" role="group" aria-label="{label} view">
					<label>
						<input
							type="radio"
							name="{label}-view"
							value="pretty"
							checked={view === 'pretty'}
							disabled={!pretty.ok}
							onchange={() => (view = 'pretty')}
						/>
						Pretty
					</label>
					<label>
						<input
							type="radio"
							name="{label}-view"
							value="raw"
							checked={view === 'raw'}
							onchange={() => (view = 'raw')}
						/>
						Raw
					</label>
				</div>
			{:else if decoded.kind === 'binary'}
				<div class="seg" role="group" aria-label="{label} view">
					<label>
						<input type="radio" name="{label}-view" value="hex" checked />
						Hex
					</label>
				</div>
			{/if}
			{#if hasBody && decoded.kind === 'text'}
				<label class="check-row wrap-toggle">
					<input type="checkbox" bind:checked={wrap} />
					<span>Wrap</span>
				</label>
			{/if}
		</div>
		<div class="row">
			{#if actions}{@render actions()}{/if}
			{#if hasBody}
				<button
					type="button"
					class="btn btn-secondary btn-sm"
					onclick={handleCopy}
					aria-label="Copy body"
				>
					<Icon name={copyState === 'copied' ? 'check' : 'copy'} size={16} />
					<span>
						{copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Press Ctrl+C' : 'Copy'}
					</span>
				</button>
			{/if}
			{#if showDownload && hasBody}
				<button
					type="button"
					class="btn btn-secondary btn-sm"
					onclick={handleDownload}
					aria-disabled={downloading ? 'true' : undefined}
					aria-label="Download body"
				>
					<Icon name="download" size={16} />
					<span>{downloading ? 'Downloading…' : 'Download'}</span>
				</button>
			{/if}
		</div>
	</div>

	{#if hint}
		<p class="field-hint">{hint}</p>
	{/if}

	{#if decoded.kind === 'empty'}
		<div class="code-well empty-well">
			<p class="muted">No body (0 bytes).</p>
		</div>
	{:else}
		{#if note}
			<p class="viewer-note" role="note">
				<Icon name="info" size={16} />
				<span>{note}</span>
			</p>
		{/if}
		{#if downloadError}
			<p class="field-error" role="alert">{downloadError}</p>
		{/if}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="code-well viewer-well {compact ? 'compact' : ''} {wrap && decoded.kind === 'text'
				? 'wrap'
				: ''}"
			tabindex="0"
			role="region"
			aria-label={label}
		>
			{#if view === 'pretty' && pretty.ok}
				<pre class="pre">{#each tokens as tok, i (i)}<span class="tok-{tok.cls}">{tok.text}</span
						>{/each}</pre>
			{:else if view === 'hex' && decoded.kind === 'binary'}
				<pre class="pre">{hexText}</pre>
			{:else if rawTruncated && decoded.text !== null}
				<pre class="pre">{decoded.text.slice(0, MAX_TEXT_PREVIEW)}</pre>
			{:else}
				<pre class="pre">{decoded.text ?? ''}</pre>
			{/if}
		</div>
	{/if}
</div>

<style>
	.viewer-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	.wrap-toggle {
		padding: 0 var(--space-2);
		align-items: center;
		gap: var(--space-1);
	}

	.viewer-note {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		font-size: var(--text-sm);
		line-height: var(--leading-sm);
		color: var(--color-ink-soft);
	}

	.viewer-note :global(svg) {
		flex: 0 0 auto;
		margin-top: var(--space-half);
	}

	.viewer-note span {
		min-width: 0;
	}

	.viewer-well {
		max-height: min(60dvh, 560px);
		min-height: 120px;
	}

	.viewer-well.compact {
		max-height: 320px;
		min-height: 80px;
	}

	.empty-well {
		min-height: 0;
	}

	.viewer-well:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}
</style>
