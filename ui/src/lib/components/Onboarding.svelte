<script lang="ts">
	import { api, ApiError, errorMessage } from '../api/client.ts';
	import { shellQuote } from '../curl.ts';
	import { presetLabel } from '../format.ts';
	import { watchStream, type StreamEvent } from '../stores/stream.svelte.ts';
	import type { Endpoint, EventSummary, Settings, VerificationPreset } from '../types.ts';
	import { suggestSlug, validateSlug } from '../validation.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import CopyButton from './CopyButton.svelte';
	import Field from './Field.svelte';
	import Icon from './Icon.svelte';
	import Input from './Input.svelte';
	import MethodBadge from './MethodBadge.svelte';
	import SecretReveal from './SecretReveal.svelte';
	import TimeText from './TimeText.svelte';
	import UrlText from './UrlText.svelte';

	interface Props {
		settings: Settings | null;
	}
	let { settings }: Props = $props();

	let name = $state('');
	let slug = $state(suggestSlug('endpoint'));
	let slugTouched = $state(false);
	let preset = $state<VerificationPreset>('posthook');
	let nameError = $state<string | null>(null);
	let slugError = $state<string | null>(null);
	let createError = $state<string | null>(null);
	let createBusy = $state(false);

	let endpoint = $state.raw<Endpoint | null>(null);
	let secret = $state<string | null>(null);
	let showSecret = $state(false);
	let firstEvent = $state.raw<EventSummary | null>(null);
	let testBusy = $state(false);
	let testStatus = $state<'idle' | 'sent' | 'error'>('idle');
	let testError = $state<string | null>(null);

	let curl = $derived.by(() => {
		if (!endpoint) return '';
		return `curl -X POST ${shellQuote(endpoint.ingress_url)} \\\n  -H 'Content-Type: application/json' \\\n  -d '{"hello":"posthook"}'`;
	});

	function onNameInput(value: string) {
		name = value;
		nameError = null;
		if (!slugTouched) slug = suggestSlug(value || 'endpoint');
	}

	function newUrl() {
		slug = suggestSlug(name || 'endpoint');
		slugTouched = true;
		slugError = null;
	}

	async function createEndpoint() {
		if (createBusy) return;
		nameError = !name.trim() ? 'Enter a name for the endpoint.' : null;
		slugError = validateSlug(slug);
		if (nameError || slugError) {
			document.getElementById(nameError ? 'ob-name' : 'ob-slug')?.focus();
			return;
		}
		createBusy = true;
		createError = null;
		try {
			const res = await api.endpoints.create({
				name: name.trim(),
				slug: slug.trim(),
				verification_preset: preset
			});
			endpoint = res.endpoint;
			if (res.secret) {
				secret = res.secret;
				showSecret = true;
			}
		} catch (err) {
			if (err instanceof ApiError && err.isConflict) {
				slugError = 'That URL is already used. Choose another.';
			} else {
				createError = errorMessage(err);
			}
		} finally {
			createBusy = false;
		}
	}

	function finishSecret() {
		showSecret = false;
		secret = null;
	}

	$effect(() => {
		const ep = endpoint;
		if (!ep) return;
		const epId = ep.id;
		let active = true;
		async function loadLatest() {
			try {
				const res = await api.events.list({ endpoint_id: epId, limit: 1 });
				if (active && res.data.length > 0) firstEvent = res.data[0];
			} catch {
				// The live stream and the next reconnect retry this.
			}
		}
		void loadLatest();
		const stop = watchStream(
			['event.received'],
			(evt: StreamEvent) => {
				if (!active) return;
				if (evt.type === 'event.received') {
					const data = evt.data as EventSummary | null;
					if (data?.endpoint_id === epId) firstEvent = data;
					return;
				}
				void loadLatest();
			},
			80
		);
		return () => {
			active = false;
			stop();
		};
	});

	async function sendTest() {
		if (!endpoint || testBusy) return;
		testBusy = true;
		testStatus = 'idle';
		testError = null;
		try {
			await api.endpoints.testEvent(endpoint.id);
			testStatus = 'sent';
		} catch (err) {
			testStatus = 'error';
			testError = `Couldn't send the test event. ${errorMessage(err)}`;
		} finally {
			testBusy = false;
		}
	}
</script>

<div class="onboarding stack-lg">
	<div class="stack-sm">
		<h1>Receive your first event.</h1>
		<p class="muted measure">Create an endpoint, then send it a request. It will show up here.</p>
	</div>

	<ol class="steps">
		<li class="step {!!endpoint && !showSecret ? 'done' : ''}">
			<div class="step-head">
				<span class="step-num" aria-hidden="true">{endpoint && !showSecret ? '✓' : '1'}</span>
				<h2 class="section-title">Create an endpoint</h2>
			</div>
			{#if !endpoint}
				<div class="step-body stack">
					{#if createError}
						<Alert tone="danger">{createError}</Alert>
					{/if}
					<Input
						id="ob-name"
						label="Name"
						placeholder="e.g. My first endpoint"
						autocomplete="off"
						value={name}
						error={nameError}
						oninput={(e) => onNameInput(e.currentTarget.value)}
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								void createEndpoint();
							}
						}}
					/>
					<Field
						label="Ingress URL"
						for="ob-slug"
						hint="Anyone with this URL can send events unless request verification rejects them."
						error={slugError}
					>
						<div class="slug-field">
							<div class="input-group slug-group">
								<div class="input-affix grow">
									<span class="affix affix-prefix">{settings?.base_url ?? ''}/in/</span>
									<input
										id="ob-slug"
										class="input input-mono has-prefix"
										autocomplete="off"
										spellcheck="false"
										bind:value={slug}
										oninput={() => {
											slugTouched = true;
											slugError = null;
										}}
										aria-invalid={slugError ? 'true' : undefined}
									/>
								</div>
								<Button variant="secondary" onclick={newUrl}>New URL</Button>
							</div>
						</div>
					</Field>
					<Field
						label="Request verification"
						for="ob-preset"
						hint={preset !== 'none'
							? 'A signing secret is generated and shown once after creation.'
							: 'Requests are stored without signature verification.'}
					>
						<select id="ob-preset" class="select" bind:value={preset}>
							<option value="none">{presetLabel('none')}</option>
							<option value="posthook">{presetLabel('posthook')}</option>
							<option value="github">{presetLabel('github')}</option>
							<option value="stripe">{presetLabel('stripe')}</option>
						</select>
					</Field>
					<div>
						<Button
							variant="primary"
							busy={createBusy}
							busyLabel="Creating…"
							onclick={createEndpoint}
						>
							Create endpoint
						</Button>
					</div>
				</div>
			{:else if showSecret && secret}
				<div class="step-body stack">
					<Alert tone="success" title="Endpoint created">
						{endpoint.name} is live. Save the signing secret before sending requests.
					</Alert>
					<SecretReveal
						title="Save your signing secret"
						valueLabel="Signing secret"
						value={secret}
						warning="Copy this signing secret now. It won't be shown again. Use it to sign requests for {presetLabel(
							endpoint.verification_preset
						)} verification."
					/>
					<div>
						<Button variant="primary" onclick={finishSecret}>Done, continue</Button>
					</div>
				</div>
			{:else}
				<p class="step-body small muted">
					<span class="strong">{endpoint.name}</span> is live at
					<span class="mono break">{endpoint.ingress_url}</span>.
				</p>
			{/if}
		</li>

		{#if endpoint && !showSecret}
			<li class="step">
				<div class="step-head">
					<span class="step-num" aria-hidden="true">2</span>
					<h2 class="section-title">Send a request</h2>
				</div>
				<div class="step-body stack">
					<p class="strong">Your endpoint is live.</p>
					<div class="field">
						<span class="field-label">Ingress URL</span>
						<div class="url-row">
							<UrlText value={endpoint.ingress_url} />
							<CopyButton value={endpoint.ingress_url} label="Copy ingress URL" />
						</div>
					</div>
					<div class="curl-block">
						<div class="spread">
							<span class="field-label">Send a request with cURL</span>
							<CopyButton value={curl} text="Copy cURL" label="Copy cURL command" />
						</div>
						<div
							class="code-well scroll-hidden"
							tabindex="0"
							role="region"
							aria-label="cURL command"
						>
							<pre>{curl}</pre>
						</div>
					</div>
					<div class="row">
						<Button variant="secondary" busy={testBusy} busyLabel="Sending…" onclick={sendTest}>
							Send test event
						</Button>
						{#if testStatus === 'sent'}
							<span class="inline-ok small">
								<Icon name="check-circle" size={16} /> Test event sent.
							</span>
						{/if}
					</div>
					{#if testStatus === 'error' && testError}
						<Alert tone="danger">{testError}</Alert>
					{/if}
				</div>
			</li>

			<li class="step">
				<div class="step-head">
					<span class="step-num" aria-hidden="true">3</span>
					<h2 class="section-title">See it arrive</h2>
				</div>
				<div class="step-body" aria-live="polite">
					{#if firstEvent}
						<div class="stack-sm">
							<p class="row strong">
								<span class="ok"><Icon name="check-circle" size={18} /></span>
								First event received.
							</p>
							<div class="arrived-row">
								<MethodBadge method={firstEvent.method} />
								<span class="mono break grow">{firstEvent.path || '/'}</span>
								<TimeText ms={firstEvent.received_at_ms} class="muted small" />
							</div>
							<div class="row">
								<a class="btn btn-primary btn-sm" href="/events/{firstEvent.id}">Open event</a>
								<a class="btn btn-secondary btn-sm" href="/endpoints/{endpoint.id}?tab=routes">
									Add a route
								</a>
							</div>
						</div>
					{:else}
						<div class="row">
							<span class="dot"></span>
							<span class="muted">Waiting for the first request…</span>
						</div>
					{/if}
				</div>
			</li>

			<li class="skip-row">
				<a class="small" href="/endpoints/{endpoint.id}">Continue to endpoint</a>
			</li>
		{/if}
	</ol>
</div>

<style>
	.onboarding {
		--step-size: calc(var(--space-5) + var(--space-1));
		--step-indent: calc(var(--step-size) + var(--space-3));
		max-width: 680px;
	}

	.onboarding h1 {
		font-size: var(--text-2xl);
		line-height: var(--leading-2xl);
		font-weight: var(--weight-semibold);
		letter-spacing: -0.015em;
	}

	.steps {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		min-width: 0;
	}

	.step {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding-inline-start: var(--step-indent);
		min-width: 0;
	}

	.step::before {
		content: '';
		position: absolute;
		left: calc((var(--step-size) - 1px) / 2);
		top: calc(var(--step-size) + var(--space-1));
		bottom: calc(var(--space-half) - var(--space-5));
		width: 1px;
		background: var(--color-hairline);
	}

	.step:last-of-type::before {
		display: none;
	}

	.step-head {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--step-size);
		min-width: 0;
	}

	.step-num {
		position: absolute;
		left: 0;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--step-size);
		height: var(--step-size);
		border-radius: var(--radius-pill);
		border: 1px solid var(--color-border-control);
		background: var(--color-surface);
		font-family: var(--font-mono);
		font-size: var(--text-mono-xs);
		font-weight: var(--weight-medium);
		color: var(--color-ink);
	}

	.step.done .step-num {
		background: var(--color-success-soft);
		border-color: transparent;
		color: var(--color-success);
	}

	.step-body {
		padding: var(--space-4);
		background: var(--color-surface);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-surface);
		min-width: 0;
	}

	.arrived-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		background: var(--color-sunken);
		border-radius: var(--radius-control);
		min-width: 0;
	}

	.ok {
		display: inline-flex;
		color: var(--color-success);
	}

	.skip-row {
		padding-inline-start: var(--step-indent);
	}

	@media (max-width: 480px) {
		.step {
			padding-inline-start: 0;
		}

		.step::before {
			display: none;
		}

		.step-num {
			position: static;
			flex: 0 0 auto;
		}

		.skip-row {
			padding-inline-start: 0;
		}
	}
</style>
