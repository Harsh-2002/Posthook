<script lang="ts">
	import { untrack } from 'svelte';
	import { api, ApiError, errorMessage } from '../api/client.ts';
	import { formatDuration } from '../format.ts';
	import type {
		Destination,
		DestinationTestResult,
		HeaderPair,
		HttpMethod,
		Settings,
		SsrfPolicy
	} from '../types.ts';
	import { validateDestinationUrl, validateHeaderName, validateInt } from '../validation.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import Field from './Field.svelte';
	import Icon from './Icon.svelte';
	import Input from './Input.svelte';
	import SecretDialog from './SecretDialog.svelte';
	import TimeText from './TimeText.svelte';

	interface Props {
		destination: Destination | null;
		settings: Settings | null;
		oncreated: (destination: Destination, secret: string | null) => void;
		onsaved: (destination: Destination) => void;
		ondelete: () => void;
	}
	let { destination, settings, oncreated, onsaved, ondelete }: Props = $props();

	const uid = $props.id();
	let isEdit = $derived(destination !== null);

	let name = $state('');
	let url = $state('');
	let method = $state<HttpMethod>('POST');
	let ssrfPolicy = $state<SsrfPolicy>('public');
	let allowHttp = $state(false);
	let timeoutEnabled = $state(false);
	let timeoutSeconds = $state('10');
	let signingSecret = $state('');

	let headerRows = $state<HeaderPair[]>([]);
	let editingHeaders = $state(false);

	let errors = $state<Record<string, string | null>>({});
	let urlTouched = $state(false);
	let formError = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let busy = $state(false);

	// Rotate + reveal
	let rotateOpen = $state(false);
	let rotateBusy = $state(false);
	let rotateError = $state<string | null>(null);
	let secretOpen = $state(false);
	let revealedSecret = $state('');
	let revealInfo = $state<string | null>(null);

	// Test request
	let testBusy = $state(false);
	let testResult = $state<DestinationTestResult | null>(null);
	let testError = $state<string | null>(null);

	// Reset the form only when switching destinations (or between create and edit), not when
	// the parent refreshes the same destination after a save or secret rotation.
	let destinationId = $derived(destination?.id ?? null);
	$effect(() => {
		void destinationId;
		untrack(() => {
			const d = destination;
			const s = settings;
			name = d?.name ?? '';
			url = d?.url ?? '';
			method = d?.method ?? 'POST';
			ssrfPolicy = d?.ssrf_policy ?? 'public';
			allowHttp = d?.allow_http ?? false;
			timeoutEnabled = d?.timeout_ms !== null && d?.timeout_ms !== undefined;
			timeoutSeconds = String(Math.round((d?.timeout_ms ?? s?.request_timeout_ms ?? 10000) / 1000));
			signingSecret = '';
			headerRows = d
				? d.extra_header_names.map((headerName) => ({ name: headerName, value: '' }))
				: [];
			editingHeaders = false;
			errors = {};
			urlTouched = false;
			formError = null;
			statusMessage = null;
			testResult = null;
			testError = null;
			rotateOpen = false;
			secretOpen = false;
			revealedSecret = '';
			revealInfo = null;
		});
	});

	let httpGloballyAllowed = $derived(settings?.allow_http_destinations ?? false);
	let httpAllowed = $derived(allowHttp && httpGloballyAllowed);
	let urlCheck = $derived(validateDestinationUrl(url, httpAllowed));
	let urlError = $derived(errors.url ?? (urlTouched || url.length > 0 ? urlCheck.error : null));

	function validateHttpAllowed(): boolean {
		return httpAllowed;
	}

	function addHeader() {
		editingHeaders = true;
		if (headerRows.length >= 10) {
			errors = { ...errors, headers: 'Up to 10 extra headers are supported.' };
			return;
		}
		headerRows = [...headerRows, { name: '', value: '' }];
		errors = { ...errors, headers: null };
	}

	function removeHeader(index: number) {
		editingHeaders = true;
		headerRows = headerRows.filter((_, i) => i !== index);
	}

	function updateHeader(index: number, patch: Partial<HeaderPair>) {
		editingHeaders = true;
		headerRows = headerRows.map((row, i) => (i === index ? { ...row, ...patch } : row));
	}

	function enableHeaderEdit() {
		editingHeaders = true;
		headerRows = (destination?.extra_header_names ?? []).map((headerName) => ({
			name: headerName,
			value: ''
		}));
	}

	function validateHeaders(): string | null {
		const names = new Set<string>();
		for (let i = 0; i < headerRows.length; i++) {
			const row = headerRows[i];
			const nameErr = validateHeaderName(row.name);
			if (nameErr) return `Header ${i + 1}: ${nameErr}`;
			if (!row.value)
				return `Header ${i + 1} (${row.name.trim()}) needs a value. Values are write-only and must be entered again after editing.`;
			const key = row.name.trim().toLowerCase();
			if (names.has(key)) return `Header ${row.name.trim()} is listed twice.`;
			names.add(key);
		}
		return null;
	}

	function buildHeadersPayload(): HeaderPair[] {
		return headerRows.map((row) => ({ name: row.name.trim(), value: row.value }));
	}

	async function save() {
		if (busy) return;
		const next: Record<string, string | null> = {};
		if (!name.trim()) next.name = 'Enter a name for the destination.';
		const check = validateDestinationUrl(url, validateHttpAllowed());
		if (check.error) next.url = check.error;
		if (timeoutEnabled) {
			next.timeout = validateInt(timeoutSeconds, 1, 60, 'Timeout');
		}
		const headersDirty = !destination || editingHeaders;
		const headersErr = headersDirty && headerRows.length > 0 ? validateHeaders() : null;
		if (headersErr) next.headers = headersErr;
		errors = next;
		if (Object.values(next).some(Boolean)) {
			const firstKey = ['name', 'url', 'timeout', 'headers'].find((k) => next[k]);
			const idMap: Record<string, string> = {
				name: `${uid}-name`,
				url: `${uid}-url`,
				timeout: `${uid}-timeout`
			};
			if (firstKey && idMap[firstKey]) document.getElementById(idMap[firstKey])?.focus();
			return;
		}
		busy = true;
		formError = null;
		statusMessage = null;
		try {
			const base = {
				name: name.trim(),
				url: url.trim(),
				method,
				ssrf_policy: ssrfPolicy,
				allow_http: allowHttp,
				timeout_ms: timeoutEnabled ? Number(timeoutSeconds) * 1000 : null
			};
			if (destination) {
				const patch: Parameters<typeof api.destinations.update>[1] = { ...base };
				if (editingHeaders) patch.headers = buildHeadersPayload();
				const res = await api.destinations.update(destination.id, patch);
				editingHeaders = false;
				statusMessage = 'Destination saved.';
				onsaved(res.destination);
			} else {
				const payload: Parameters<typeof api.destinations.create>[0] = { ...base };
				if (headerRows.length > 0) payload.headers = buildHeadersPayload();
				if (signingSecret.trim()) payload.signing_secret = signingSecret.trim();
				const res = await api.destinations.create(payload);
				signingSecret = '';
				oncreated(res.destination, res.signing_secret);
			}
		} catch (err) {
			if (err instanceof ApiError && err.isConflict) {
				formError = err.message || 'A destination update conflicted with the current state.';
			} else {
				formError = errorMessage(err);
			}
		} finally {
			busy = false;
		}
	}

	async function rotateSecret() {
		if (!destination || rotateBusy) return;
		rotateBusy = true;
		rotateError = null;
		try {
			const res = await api.destinations.rotateSecret(destination.id);
			revealedSecret = res.signing_secret;
			revealInfo = res.destination.previous_signing_secret_until_ms
				? `Rotated. The previous secret hint ····${res.destination.previous_signing_secret_hint ?? ''} stops being used for new attempts after the grace window. New deliveries are signed with the new secret immediately.`
				: 'Rotated. New deliveries are signed with the new secret immediately.';
			rotateOpen = false;
			secretOpen = true;
			onsaved(res.destination);
		} catch (err) {
			rotateError = errorMessage(err);
		} finally {
			rotateBusy = false;
		}
	}

	function closeReveal() {
		secretOpen = false;
		revealedSecret = '';
		revealInfo = null;
	}

	async function sendTest() {
		if (!destination || testBusy) return;
		testBusy = true;
		testError = null;
		testResult = null;
		try {
			testResult = await api.destinations.test(destination.id);
		} catch (err) {
			testError = errorMessage(err);
		} finally {
			testBusy = false;
		}
	}

	let testSummary = $derived.by(() => {
		if (!testResult) return '';
		const dur =
			testResult.duration_ms !== null ? ` in ${formatDuration(testResult.duration_ms)}` : '';
		if (testResult.ok) {
			return `${testResult.status ?? 200} OK${dur} — the destination received the test request.`;
		}
		if (testResult.error) {
			return `${testResult.error}${testResult.status ? ` (HTTP ${testResult.status})` : ''}${dur}`;
		}
		return `The destination returned HTTP ${testResult.status ?? 'error'}${dur}.`;
	});
</script>

<div class="stack-lg">
	{#if formError}
		<Alert tone="danger" title="Couldn't save">{formError} Your changes are still here.</Alert>
	{/if}
	{#if statusMessage}
		<Alert tone="success" role="status">{statusMessage}</Alert>
	{/if}

	<form
		class="stack-lg"
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
		novalidate
	>
		<section class="form-section">
			<div class="form-section-head">
				<h2 class="section-title">Target</h2>
				<p class="field-hint">Where PostHook sends matching events.</p>
			</div>
			<Input
				id="{uid}-name"
				label="Name"
				placeholder="e.g. Billing API"
				autocomplete="off"
				bind:value={name}
				error={errors.name}
				oninput={() => (errors = { ...errors, name: null })}
			/>
			<Input
				id="{uid}-url"
				label="URL"
				type="url"
				inputmode="url"
				placeholder="https://api.example.com/hooks/orders"
				autocomplete="off"
				spellcheck={false}
				bind:value={url}
				error={urlError}
				hint="Redirects aren't followed. A 3xx response is a permanent failure."
				oninput={() => (errors = { ...errors, url: null })}
				onblur={() => (urlTouched = true)}
			/>
			{#if urlCheck.warning && !urlCheck.error}
				<Alert tone="warning" title="Plain http:// destination">{urlCheck.warning}</Alert>
			{/if}
			<div class="form-grid cols-2">
				<Field label="Method" for="{uid}-method" hint="Deliveries always send a request body.">
					<select id="{uid}-method" class="select" bind:value={method}>
						<option value="POST">POST</option>
						<option value="PUT">PUT</option>
						<option value="PATCH">PATCH</option>
					</select>
				</Field>
				<Field
					label="Address policy"
					for="{uid}-ssrf"
					hint="Public blocks private, loopback, and link-local addresses. Private allows RFC1918 and loopback for LAN services; link-local and metadata addresses are always blocked."
				>
					<select id="{uid}-ssrf" class="select" bind:value={ssrfPolicy}>
						<option value="public">Public only</option>
						<option value="private">Private networks allowed</option>
					</select>
				</Field>
			</div>
			<label class="check-row" aria-disabled={!httpGloballyAllowed}>
				<input type="checkbox" bind:checked={allowHttp} disabled={!httpGloballyAllowed} />
				<span class="check-text">
					<span>Allow plain http:// for this destination</span>
					<span class="check-hint">
						{#if httpGloballyAllowed}
							Only for local services on networks you trust. Otherwise destination URLs must use
							https://.
						{:else}
							Plain http is off for this instance. Turn on Allow http destinations in Settings →
							Delivery &amp; retries first.
						{/if}
					</span>
				</span>
			</label>
			<div class="stack-sm">
				<label class="check-row">
					<input type="checkbox" bind:checked={timeoutEnabled} />
					<span class="check-text">
						<span>Override request timeout</span>
						<span class="check-hint">
							Default from Settings: {Math.round((settings?.request_timeout_ms ?? 10000) / 1000)} s.
						</span>
					</span>
				</label>
				{#if timeoutEnabled}
					<Input
						id="{uid}-timeout"
						label="Timeout"
						type="number"
						inputmode="numeric"
						min={1}
						max={60}
						suffix="seconds"
						bind:value={timeoutSeconds}
						error={errors.timeout}
						oninput={() => (errors = { ...errors, timeout: null })}
					/>
				{/if}
			</div>
		</section>

		<section class="form-section">
			<div class="form-section-head">
				<h2 class="section-title">Signed deliveries</h2>
				<p class="field-hint">
					A destination signing secret signs every attempt with HMAC-SHA256 in the configured
					signature and timestamp headers.
				</p>
			</div>
			{#if isEdit && destination}
				<div class="secret-state">
					<div class="stack-sm">
						<span class="field-label">Signing secret</span>
						{#if destination.signing_secret_hint}
							<span class="mono small">Secret set ····{destination.signing_secret_hint}</span>
						{:else}
							<span class="small muted">
								No signing secret. Deliveries to this destination are unsigned.
							</span>
						{/if}
						{#if destination.previous_signing_secret_hint && destination.previous_signing_secret_until_ms}
							<span class="small muted">
								Previous secret ····{destination.previous_signing_secret_hint} in grace period until
								<TimeText ms={destination.previous_signing_secret_until_ms} mode="absolute" zone />.
							</span>
						{/if}
					</div>
					<Button
						variant="secondary"
						onclick={() => {
							rotateError = null;
							rotateOpen = true;
						}}
					>
						<Icon name="rotate" size={16} /> Rotate secret
					</Button>
				</div>
			{:else}
				<Input
					id="{uid}-secret"
					label="Signing secret"
					optional
					hint={settings?.require_signing_secret
						? 'The owner requires signing secrets on new destinations. Leave blank and PostHook generates one, shown once after saving.'
						: 'Leave blank and PostHook generates one, shown once after saving.'}
					mono
					autocomplete="off"
					spellcheck={false}
					bind:value={signingSecret}
				/>
			{/if}
		</section>

		<section class="form-section">
			<div class="form-section-head">
				<h2 class="section-title">Extra headers</h2>
				<p class="field-hint">
					Sent on every delivery. Values are write-only: once saved they are never shown again.
				</p>
			</div>
			{#if isEdit && !editingHeaders}
				{#if destination && destination.extra_header_names.length > 0}
					<div class="row">
						{#each destination.extra_header_names as headerName (headerName)}
							<span class="chip chip-neutral mono">{headerName}</span>
						{/each}
					</div>
					<p class="small muted">
						Stored values are hidden. Replacing headers requires entering every value again.
					</p>
				{:else}
					<p class="small muted">No extra headers.</p>
				{/if}
				<div class="form-actions">
					<Button variant="secondary" onclick={enableHeaderEdit}>
						<Icon name="edit" size={16} />
						{destination && destination.extra_header_names.length > 0
							? 'Replace extra headers'
							: 'Add extra headers'}
					</Button>
				</div>
			{:else}
				{#if isEdit}
					<p class="small muted">
						Saving replaces all stored extra headers. Existing values can't be shown — enter a value
						for every header you keep.
					</p>
				{/if}
				{#if headerRows.length > 0}
					<div class="stack-sm">
						{#each headerRows as row, i (i)}
							<div class="header-row">
								<div class="field">
									<label class="sr-only" for="{uid}-hname-{i}">Header {i + 1} name</label>
									<input
										id="{uid}-hname-{i}"
										class="input input-mono"
										placeholder="Header name"
										autocomplete="off"
										spellcheck="false"
										value={row.name}
										oninput={(e) => updateHeader(i, { name: e.currentTarget.value })}
									/>
								</div>
								<div class="field">
									<label class="sr-only" for="{uid}-hval-{i}">Header {i + 1} value</label>
									<input
										id="{uid}-hval-{i}"
										class="input input-mono"
										type="password"
										placeholder="Value (write-only)"
										autocomplete="off"
										spellcheck="false"
										value={row.value}
										oninput={(e) => updateHeader(i, { value: e.currentTarget.value })}
									/>
								</div>
								<button
									type="button"
									class="btn btn-ghost btn-icon"
									aria-label="Remove header {i + 1}"
									onclick={() => removeHeader(i)}
								>
									<Icon name="trash" size={16} />
								</button>
							</div>
						{/each}
					</div>
				{/if}
				{#if errors.headers}
					<p class="field-error" role="alert">
						<Icon name="alert-circle" size={15} />
						{errors.headers}
					</p>
				{/if}
				<div class="form-actions">
					<Button variant="secondary" onclick={addHeader} disabled={headerRows.length >= 10}>
						<Icon name="plus" size={16} /> Add header
					</Button>
					{#if isEdit}
						<Button
							variant="ghost"
							onclick={() => {
								editingHeaders = false;
								headerRows = (destination?.extra_header_names ?? []).map((headerName) => ({
									name: headerName,
									value: ''
								}));
								errors = { ...errors, headers: null };
							}}
						>
							Cancel header changes
						</Button>
					{/if}
				</div>
			{/if}
		</section>

		<div class="form-actions">
			<Button type="submit" variant="primary" {busy} busyLabel="Saving…">
				{isEdit ? 'Save destination' : 'Add destination'}
			</Button>
			{#if isEdit}
				<a class="btn btn-secondary" href="/destinations">Back to destinations</a>
			{:else}
				<a class="btn btn-secondary" href="/destinations">Cancel</a>
			{/if}
		</div>
	</form>

	{#if isEdit && destination}
		<section class="form-section">
			<div class="form-section-head">
				<h2 class="section-title">Send test request</h2>
				<p class="field-hint">
					Sends a synthetic test request to {destination.url} with the current method, headers, and timeout.
					No event is stored.
				</p>
			</div>
			<div class="form-actions">
				<Button
					variant="secondary"
					busy={testBusy}
					busyLabel="Sending test request…"
					onclick={sendTest}
				>
					<Icon name="send" size={16} /> Send test request
				</Button>
			</div>
			{#if testError}
				<Alert tone="danger" title="Couldn't send the test request">{testError}</Alert>
			{:else if testResult}
				<Alert tone={testResult.ok ? 'success' : 'danger'} role="status">
					{testSummary}
				</Alert>
			{/if}
		</section>

		<section class="stack danger-zone">
			<div class="form-section-head">
				<h2 class="section-title">Danger zone</h2>
				<p class="field-hint">
					Deleting a destination removes it from routes that use it. Existing deliveries and attempt
					logs stay.
				</p>
			</div>
			<div class="form-actions">
				<Button variant="quiet-danger" onclick={ondelete}>
					<Icon name="trash" size={16} /> Delete destination…
				</Button>
			</div>
		</section>
	{/if}
</div>

<ConfirmDialog
	bind:open={rotateOpen}
	title="Rotate signing secret?"
	body="Deliveries are signed with the new secret immediately. Update the receiver or its verification will fail. The previous secret hint stays listed until its grace window ends."
	confirmLabel="Rotate secret"
	busyLabel="Rotating…"
	tone="primary"
	busy={rotateBusy}
	error={rotateError}
	onclose={() => (rotateOpen = false)}
	onconfirm={rotateSecret}
/>

<SecretDialog
	bind:open={secretOpen}
	title="New signing secret"
	valueLabel="Signing secret"
	value={revealedSecret}
	warning="Copy this signing secret now. It won't be shown again."
	onclose={closeReveal}
>
	{#if revealInfo}
		<Alert tone="info">{revealInfo}</Alert>
	{/if}
</SecretDialog>

<style>
	.header-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		align-items: center;
	}

	@media (min-width: 640px) {
		.header-row {
			grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr) auto;
		}
	}
</style>
