<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, errorMessage } from '#lib/api/client.ts';
	import type { ApiKey, ApiKeyPreset, ApiKeyScope, Settings } from '#lib/types.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import Dialog from '#lib/components/Dialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Field from '#lib/components/Field.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Input from '#lib/components/Input.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SecretReveal from '#lib/components/SecretReveal.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('API keys');

	const ALL_SCOPES: ApiKeyScope[] = ['read', 'replay', 'manage', 'keys'];
	const SCOPE_INFO: Record<ApiKeyScope, { label: string; description: string }> = {
		read: { label: 'Read', description: 'View endpoints, events, deliveries, settings' },
		replay: { label: 'Replay & retry', description: 'Replay events and retry deliveries' },
		manage: {
			label: 'Configure',
			description: 'Create and edit endpoints, routes, destinations, settings'
		},
		keys: { label: 'Manage keys', description: 'Create and revoke API keys' }
	};
	const PRESETS: { id: ApiKeyPreset; label: string; scopes: ApiKeyScope[] }[] = [
		{ id: 'read', label: 'Read-only', scopes: ['read'] },
		{ id: 'operator', label: 'Operator', scopes: ['read', 'replay'] },
		{ id: 'admin', label: 'Admin', scopes: ['read', 'replay', 'manage', 'keys'] }
	];

	let keys = $state.raw<ApiKey[]>([]);
	let settings = $state.raw<Settings | null>(null);
	let loading = $state(true);
	let loaded = false;
	let error = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let mounted = true;
	let reloadTick = $state(0);

	// Create dialog
	let createOpen = $state(false);
	let keyName = $state('');
	let keyScopes = $state<Record<ApiKeyScope, boolean>>({
		read: true,
		replay: true,
		manage: false,
		keys: false
	});
	let keyExpiry = $state('90');
	let nameError = $state<string | null>(null);
	let scopesError = $state<string | null>(null);
	let createError = $state<string | null>(null);
	let createBusy = $state(false);
	let created = $state<{ apiKey: ApiKey; token: string } | null>(null);

	// Revoke
	let revokeTarget = $state<ApiKey | null>(null);
	let revokeOpen = $state(false);

	async function load(showSkeleton: boolean) {
		if (showSkeleton) loading = true;
		try {
			const [keysRes, setRes] = await Promise.all([
				api.apiKeys.list(),
				settings ? Promise.resolve(settings) : api.settings.get().catch(() => null)
			]);
			if (!mounted) return;
			keys = keysRes.data;
			if (setRes) settings = setRes;
			error = null;
			loaded = true;
		} catch (err) {
			if (!mounted) return;
			if (showSkeleton || !loaded) error = errorMessage(err);
		} finally {
			if (mounted) loading = false;
		}
	}

	$effect(() => {
		mounted = true;
		const tick = reloadTick;
		void tick;
		void load(!loaded);
		return () => {
			mounted = false;
		};
	});

	$effect(() => {
		if (page.url.searchParams.get('new') === '1') {
			openCreate();
			void goto('/api-keys', { replace: true, reset: false });
		}
	});

	let selectedScopes = $derived(ALL_SCOPES.filter((s) => keyScopes[s]));
	let matchingPreset = $derived(
		PRESETS.find(
			(p) =>
				p.scopes.length === selectedScopes.length &&
				p.scopes.every((s) => selectedScopes.includes(s))
		)?.id ?? null
	);

	function openCreate() {
		keyName = '';
		keyScopes = { read: true, replay: true, manage: false, keys: false };
		keyExpiry = '90';
		nameError = null;
		scopesError = null;
		createError = null;
		createBusy = false;
		created = null;
		createOpen = true;
	}

	function applyPreset(preset: ApiKeyPreset) {
		const found = PRESETS.find((p) => p.id === preset);
		if (!found) return;
		keyScopes = {
			read: found.scopes.includes('read'),
			replay: found.scopes.includes('replay'),
			manage: found.scopes.includes('manage'),
			keys: found.scopes.includes('keys')
		};
		scopesError = null;
	}

	function toggleScope(scope: ApiKeyScope, checked: boolean) {
		keyScopes = { ...keyScopes, [scope]: checked };
		scopesError = null;
	}

	async function createKey() {
		if (createBusy) return;
		nameError = !keyName.trim()
			? 'Enter a name for the key.'
			: keyName.trim().length > 60
				? 'Key names can be at most 60 characters.'
				: null;
		scopesError = selectedScopes.length === 0 ? 'Choose at least one scope.' : null;
		if (nameError || scopesError) return;
		createBusy = true;
		createError = null;
		try {
			const res = await api.apiKeys.create({
				name: keyName.trim(),
				scopes: selectedScopes,
				expires_in_days: keyExpiry === 'never' ? null : (Number(keyExpiry) as 30 | 90 | 365)
			});
			created = { apiKey: res.api_key, token: res.token };
			void load(false);
		} catch (err) {
			createError = errorMessage(err);
		} finally {
			createBusy = false;
		}
	}

	function closeCreate() {
		const wasCreated = !!created;
		created = null;
		createOpen = false;
		if (wasCreated) {
			statusMessage = 'API key created.';
			void load(false);
		}
	}

	// Token kept in component memory only while the reveal is open.
	let tokenMemory = $state('');
	$effect(() => {
		if (created) tokenMemory = created.token;
		else tokenMemory = '';
	});

	function openRevoke(key: ApiKey) {
		revokeTarget = key;
		revokeOpen = true;
	}

	async function confirmRevoke() {
		if (!revokeTarget) return;
		const res = await api.apiKeys.revoke(revokeTarget.id);
		const name = revokeTarget.name;
		keys = keys.map((k) => (k.id === res.api_key.id ? res.api_key : k));
		revokeOpen = false;
		revokeTarget = null;
		statusMessage = `API key “${name}” revoked.`;
	}

	function scopeSummary(scopes: string[]): string {
		const preset = PRESETS.find(
			(p) => p.scopes.length === scopes.length && p.scopes.every((s) => scopes.includes(s))
		);
		if (preset) return preset.label;
		if (scopes.length === 0) return 'No scopes';
		return scopes
			.map((s) => {
				const info = SCOPE_INFO[s as ApiKeyScope];
				return info ? info.label : s;
			})
			.join(' · ');
	}

	function isExpired(key: ApiKey): boolean {
		return key.expires_at_ms !== null && key.expires_at_ms <= Date.now();
	}

	let curlSnippet = $derived.by(() => {
		const base =
			settings?.base_url ??
			(typeof location !== 'undefined' ? location.origin : 'https://posthook.example');
		return `curl -H "Authorization: Bearer $POSTHOOK_API_KEY" \\\n  ${base}/api/v1/overview`;
	});
</script>

<div class="page">
	<PageHeader
		title="API keys"
		description="Bearer tokens for the management API. Ingress URLs don't need a key."
	>
		{#snippet actions()}
			<Button variant="primary" onclick={openCreate}>
				<Icon name="plus" size={16} /> Create API key
			</Button>
		{/snippet}
	</PageHeader>

	{#if statusMessage}
		<Alert tone="success" role="status">{statusMessage}</Alert>
	{/if}

	{#if error && keys.length === 0}
		<Alert tone="danger" title="Couldn't load API keys">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => load(true)}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if loading && keys.length === 0}
		<div class="panel" aria-busy="true">
			<p class="sr-only" role="status">Loading API keys…</p>
			{#each Array.from({ length: 4 }) as _, i (i)}
				<div class="skeleton-row">
					<Skeleton width="30%" height="16px" />
					<Skeleton width="120px" height="14px" />
					<Skeleton width="90px" height="14px" />
				</div>
			{/each}
		</div>
	{:else if keys.length === 0}
		<div class="panel">
			<EmptyState icon="api-keys" title="No API keys yet">
				API keys let scripts and agents use the management API. Ingress URLs don't need a key.
				{#snippet actions()}
					<Button variant="primary" onclick={openCreate}>Create API key</Button>
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		<div class="table-wrap hide-until-wide">
			<table class="data">
				<caption class="sr-only">API keys</caption>
				<thead>
					<tr>
						<th scope="col">Name</th>
						<th scope="col">Key</th>
						<th scope="col">Scopes</th>
						<th scope="col">Created</th>
						<th scope="col">Last used</th>
						<th scope="col">Expires</th>
						<th scope="col"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each keys as key (key.id)}
						<tr>
							<td>
								<span class="strong">{key.name}</span>
								{#if key.revoked_at_ms}
									<div><span class="chip chip-neutral">Revoked</span></div>
								{:else if isExpired(key)}
									<div><span class="chip chip-danger">Expired</span></div>
								{/if}
							</td>
							<td>
								<span class="row-nowrap">
									<span class="mono small">phk_{key.prefix}…</span>
									<CopyButton value={key.prefix} label="Copy key prefix" />
								</span>
							</td>
							<td class="small">{scopeSummary(key.scopes)}</td>
							<td class="small"><TimeText ms={key.created_at_ms} /></td>
							<td class="small">
								{#if key.last_used_at_ms}
									<TimeText ms={key.last_used_at_ms} />
								{:else}
									<span class="muted">Never</span>
								{/if}
							</td>
							<td class="small">
								{#if key.expires_at_ms === null}
									Never
								{:else}
									<span class={isExpired(key) ? 'expired-text' : ''}>
										<TimeText ms={key.expires_at_ms} />
									</span>
								{/if}
							</td>
							<td class="cell-actions">
								{#if !key.revoked_at_ms}
									<Button variant="quiet-danger" size="sm" onclick={() => openRevoke(key)}>
										Revoke
									</Button>
								{:else}
									<span class="xs muted">Revoked <TimeText ms={key.revoked_at_ms} /></span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<ul class="mobile-cards show-until-wide">
			{#each keys as key (key.id)}
				<li class="mobile-card">
					<div class="spread">
						<span class="strong">{key.name}</span>
						<div class="row">
							{#if key.revoked_at_ms}
								<span class="chip chip-neutral">Revoked</span>
							{:else if isExpired(key)}
								<span class="chip chip-danger">Expired</span>
							{:else}
								<span class="chip chip-success"><Icon name="check-circle" size={13} /> Active</span>
							{/if}
						</div>
					</div>
					<div class="row">
						<span class="mono small">phk_{key.prefix}…</span>
						<CopyButton value={key.prefix} label="Copy key prefix" />
					</div>
					<p class="xs muted">
						{scopeSummary(key.scopes)} · created <TimeText ms={key.created_at_ms} /> · last used
						{#if key.last_used_at_ms}<TimeText ms={key.last_used_at_ms} />{:else}never{/if} · expires
						{#if key.expires_at_ms === null}never{:else}<TimeText ms={key.expires_at_ms} />{/if}
					</p>
					{#if !key.revoked_at_ms}
						<div>
							<Button variant="quiet-danger" size="sm" onclick={() => openRevoke(key)}>
								Revoke key
							</Button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>

<Dialog
	bind:open={createOpen}
	title={created ? 'API key created' : 'Create API key'}
	description={created ? undefined : 'Give scripts and agents scoped access to the management API.'}
	size="md"
	busy={createBusy}
	onclose={closeCreate}
>
	{#if created}
		<SecretReveal
			title="Copy your API key now"
			valueLabel="API key"
			value={tokenMemory}
			warning="Copy your API key now. It won't be shown again. Store it in a secret manager; you can't view it again after closing this dialog."
		/>
		<div class="stack-sm">
			<span class="field-label">Use it with the management API</span>
			<div class="curl-block">
				<div class="spread">
					<span class="xs muted">
						Set <code>POSTHOOK_API_KEY</code> in your shell or secret store first.
					</span>
					<CopyButton value={curlSnippet} text="Copy example" label="Copy API example command" />
				</div>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="code-well scroll-hidden"
					role="region"
					tabindex="0"
					aria-label="Example API request"
				>
					<pre>{curlSnippet}</pre>
				</div>
			</div>
		</div>
	{:else}
		{#if createError}
			<Alert tone="danger">{createError}</Alert>
		{/if}
		<Input
			id="key-name"
			label="Name"
			placeholder="e.g. CI deploy"
			hint="Shown in this list. Up to 60 characters."
			autocomplete="off"
			bind:value={keyName}
			error={nameError}
			oninput={() => (nameError = null)}
		/>
		<fieldset class="field">
			<legend class="field-label">Scopes</legend>
			<div class="row" role="radiogroup" aria-label="Scope preset">
				{#each PRESETS as preset (preset.id)}
					<label class="preset-pill">
						<input
							type="radio"
							name="key-preset"
							value={preset.id}
							checked={matchingPreset === preset.id}
							onchange={() => applyPreset(preset.id)}
						/>
						<span>{preset.label}</span>
					</label>
				{/each}
				{#if matchingPreset === null}
					<span class="chip chip-neutral">Custom</span>
				{/if}
			</div>
			<div class="scope-list">
				{#each ALL_SCOPES as scope (scope)}
					<label class="check-row">
						<input
							type="checkbox"
							checked={keyScopes[scope]}
							onchange={(e) => toggleScope(scope, e.currentTarget.checked)}
						/>
						<span class="check-text">
							<span class="strong">{SCOPE_INFO[scope].label}</span>
							<span class="check-hint">{SCOPE_INFO[scope].description}</span>
						</span>
					</label>
				{/each}
			</div>
			{#if scopesError}
				<p class="field-error" role="alert"><Icon name="alert-circle" size={16} /> {scopesError}</p>
			{/if}
		</fieldset>
		<Field
			label="Expires"
			for="key-expiry"
			hint="Expired keys stop authenticating and stay listed until revoked."
		>
			<select id="key-expiry" class="select" bind:value={keyExpiry}>
				<option value="30">30 days</option>
				<option value="90">90 days</option>
				<option value="365">1 year</option>
				<option value="never">Never</option>
			</select>
		</Field>
	{/if}
	{#snippet footer()}
		{#if created}
			<Button variant="primary" onclick={closeCreate}>Done</Button>
		{:else}
			<Button variant="secondary" onclick={closeCreate} disabled={createBusy}>Cancel</Button>
			<Button variant="primary" busy={createBusy} busyLabel="Creating key…" onclick={createKey}>
				Create key
			</Button>
		{/if}
	{/snippet}
</Dialog>

<ConfirmDialog
	bind:open={revokeOpen}
	title={`Revoke “${revokeTarget?.name ?? ''}”?`}
	body={`Requests using this key start failing immediately. The key prefix phk_${revokeTarget?.prefix ?? ''} stops authenticating. This can't be undone.`}
	confirmLabel="Revoke key"
	busyLabel="Revoking…"
	onclose={() => {
		revokeOpen = false;
		revokeTarget = null;
	}}
	onconfirm={confirmRevoke}
/>

<style>
	.expired-text {
		color: var(--color-danger);
	}

	.preset-pill {
		position: relative;
		display: inline-flex;
		align-items: center;
		min-height: var(--control-md);
		padding: 0 var(--space-3);
		border: 1px solid var(--color-border-control);
		border-radius: var(--radius-control);
		background: var(--color-surface);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		cursor: pointer;
	}

	.preset-pill input {
		position: absolute;
		opacity: 0;
		inset: 0;
		cursor: pointer;
	}

	.preset-pill:has(input:checked) {
		background: var(--color-accent-soft);
		border-color: var(--color-accent);
		color: var(--color-accent-soft-ink);
	}

	.preset-pill:has(input:focus-visible) {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.scope-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-half);
	}

	.scope-list .check-row {
		align-items: flex-start;
	}
</style>
