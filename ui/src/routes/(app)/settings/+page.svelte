<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { api, errorMessage } from '#lib/api/client.ts';
	import { formatClock } from '#lib/format.ts';
	import { prefs } from '#lib/stores/prefs.svelte.ts';
	import { pwa } from '#lib/stores/pwa.svelte.ts';
	import { session } from '#lib/stores/session.svelte.ts';
	import type { Settings } from '#lib/types.ts';
	import { validateBaseUrl, validateInt } from '#lib/validation.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Field from '#lib/components/Field.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Input from '#lib/components/Input.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PasswordInput from '#lib/components/PasswordInput.svelte';
	import ShortcutsDialog from '#lib/components/ShortcutsDialog.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import ThemeControl from '#lib/components/ThemeControl.svelte';
	import { setTitle } from '#lib/title.ts';

	setTitle('Settings');

	type SectionId = 'instance' | 'retention' | 'delivery' | 'signing';

	interface Draft {
		base_url: string;
		event_retention_days: string;
		dead_letter_retention_days: string;
		max_payload_value: string;
		max_payload_unit: 'KiB' | 'MiB';
		ingress_rate_limit_rpm: string;
		request_timeout_s: string;
		max_attempts: string;
		base_delay_s: string;
		max_delay_s: string;
		honor_retry_after: boolean;
		concurrent_deliveries: string;
		allow_http_destinations: boolean;
		signature_header: string;
		timestamp_header: string;
		signature_tolerance_s: string;
		rotation_grace_minutes: string;
		require_signing_secret: boolean;
	}

	const SECTIONS: { id: string; label: string }[] = [
		{ id: 'instance', label: 'Instance' },
		{ id: 'retention', label: 'Retention & limits' },
		{ id: 'delivery', label: 'Delivery & retries' },
		{ id: 'signing', label: 'Signing' },
		{ id: 'account', label: 'Account' },
		{ id: 'appearance', label: 'Appearance' },
		{ id: 'about', label: 'About' }
	];
	let visibleSections = $derived(
		SECTIONS.filter((section) => section.id !== 'account' || session.state === 'signed_in')
	);

	const SECTION_TITLES: Record<SectionId, string> = {
		instance: 'Instance',
		retention: 'Retention & limits',
		delivery: 'Delivery & retries',
		signing: 'Signing'
	};

	const SECTION_FIELDS: Record<SectionId, (keyof Draft)[]> = {
		instance: ['base_url'],
		retention: [
			'event_retention_days',
			'dead_letter_retention_days',
			'max_payload_value',
			'max_payload_unit',
			'ingress_rate_limit_rpm'
		],
		delivery: [
			'request_timeout_s',
			'max_attempts',
			'base_delay_s',
			'max_delay_s',
			'honor_retry_after',
			'concurrent_deliveries',
			'allow_http_destinations'
		],
		signing: [
			'signature_header',
			'timestamp_header',
			'signature_tolerance_s',
			'rotation_grace_minutes',
			'require_signing_secret'
		]
	};

	const FIELD_IDS: Record<string, string> = {
		base_url: 'set-base-url',
		event_retention_days: 'set-event-retention',
		dead_letter_retention_days: 'set-dead-retention',
		max_payload_value: 'set-max-payload',
		max_payload_unit: 'set-max-payload-unit',
		ingress_rate_limit_rpm: 'set-rate-limit',
		request_timeout_s: 'set-timeout',
		max_attempts: 'set-max-attempts',
		base_delay_s: 'set-base-delay',
		max_delay_s: 'set-max-delay',
		concurrent_deliveries: 'set-concurrent',
		signature_header: 'set-signature-header',
		timestamp_header: 'set-timestamp-header',
		signature_tolerance_s: 'set-tolerance',
		rotation_grace_minutes: 'set-grace',
		allow_http_destinations: 'set-allow-http',
		require_signing_secret: 'set-require-secret',
		honor_retry_after: 'set-retry-after'
	};

	function payloadParts(bytes: number): { value: string; unit: 'KiB' | 'MiB' } {
		if (bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0) {
			return { value: String(bytes / (1024 * 1024)), unit: 'MiB' };
		}
		return { value: String(Math.round(bytes / 1024)), unit: 'KiB' };
	}

	function draftFromSettings(s: Settings): Draft {
		const payload = payloadParts(s.max_payload_bytes);
		return {
			base_url: s.base_url,
			event_retention_days: String(s.event_retention_days),
			dead_letter_retention_days: String(s.dead_letter_retention_days),
			max_payload_value: payload.value,
			max_payload_unit: payload.unit,
			ingress_rate_limit_rpm: String(s.ingress_rate_limit_rpm),
			request_timeout_s: String(Math.round(s.request_timeout_ms / 1000)),
			max_attempts: String(s.max_attempts),
			base_delay_s: String(Math.round(s.base_delay_ms / 1000)),
			max_delay_s: String(Math.round(s.max_delay_ms / 1000)),
			honor_retry_after: s.honor_retry_after,
			concurrent_deliveries: String(s.concurrent_deliveries),
			allow_http_destinations: s.allow_http_destinations,
			signature_header: s.signature_header,
			timestamp_header: s.timestamp_header,
			signature_tolerance_s: String(s.signature_tolerance_s),
			rotation_grace_minutes: String(s.rotation_grace_minutes),
			require_signing_secret: s.require_signing_secret
		};
	}

	let settings = $state.raw<Settings | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let mounted = true;
	let loaded = false;
	let reloadTick = $state(0);

	let draft = $state<Draft>({
		base_url: '',
		event_retention_days: '30',
		dead_letter_retention_days: '30',
		max_payload_value: '1',
		max_payload_unit: 'MiB',
		ingress_rate_limit_rpm: '0',
		request_timeout_s: '10',
		max_attempts: '5',
		base_delay_s: '30',
		max_delay_s: '3600',
		honor_retry_after: true,
		concurrent_deliveries: '16',
		allow_http_destinations: false,
		signature_header: 'X-Posthook-Signature',
		timestamp_header: 'X-Posthook-Timestamp',
		signature_tolerance_s: '300',
		rotation_grace_minutes: '60',
		require_signing_secret: true
	});

	let savedDraft = $derived<Draft | null>(settings ? draftFromSettings(settings) : null);

	let errors = $state<Record<string, string | null>>({});
	let savingSection = $state<SectionId | null>(null);
	let saveErrors = $state<Record<string, string | null>>({});
	let savedFlash = $state<Record<string, boolean>>({});
	let saved = $state<Record<string, string>>({});
	let flashTimers: Record<string, ReturnType<typeof setTimeout>> = {};

	// Leave guard
	let leaveOpen = $state(false);
	let pendingHref = $state<string | null>(null);
	let allowLeave = false;
	let shortcutsOpen = $state(false);

	async function load(showSkeleton: boolean) {
		if (showSkeleton) loading = true;
		try {
			const res = await api.settings.get();
			if (!mounted) return;
			settings = res;
			draft = draftFromSettings(res);
			if (!loaded) {
				error = null;
				loaded = true;
			}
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

	function isDirty(id: SectionId): boolean {
		if (!savedDraft) return false;
		return SECTION_FIELDS[id].some((field) => draft[field] !== savedDraft[field]);
	}

	let dirtySections = $derived(
		(savedDraft ? (['instance', 'retention', 'delivery', 'signing'] as SectionId[]) : []).filter(
			(id) => isDirty(id)
		)
	);
	let anyDirty = $derived(dirtySections.length > 0);

	function discard(id: SectionId) {
		if (!savedDraft) return;
		const next = { ...draft };
		for (const field of SECTION_FIELDS[id]) {
			// @ts-expect-error indexed assignment across union keys
			next[field] = savedDraft[field];
		}
		draft = next;
		const nextErrors = { ...errors };
		for (const field of SECTION_FIELDS[id]) delete nextErrors[field];
		errors = nextErrors;
		const nextSave = { ...saveErrors };
		nextSave[id] = null;
		saveErrors = nextSave;
	}

	function clearFlash(id: string) {
		if (savedFlash[id]) savedFlash = { ...savedFlash, [id]: false };
		if (flashTimers[id]) clearTimeout(flashTimers[id]);
	}

	function flashSaved(id: SectionId, message = 'Saved.') {
		savedFlash = { ...savedFlash, [id]: true };
		saved = { ...saved, [id]: message };
		if (flashTimers[id]) clearTimeout(flashTimers[id]);
		flashTimers[id] = setTimeout(() => {
			savedFlash = { ...savedFlash, [id]: false };
		}, 4000);
	}

	function setDraft<K extends keyof Draft>(key: K, value: Draft[K]) {
		draft = { ...draft, [key]: value };
		if (errors[key]) errors = { ...errors, [key]: null };
	}

	function validateSection(id: SectionId): Record<string, string | null> {
		const e: Record<string, string | null> = {};
		if (id === 'instance') {
			e.base_url = validateBaseUrl(draft.base_url);
		} else if (id === 'retention') {
			e.event_retention_days = validateInt(draft.event_retention_days, 1, 365, 'Event retention');
			e.dead_letter_retention_days = validateInt(
				draft.dead_letter_retention_days,
				1,
				365,
				'Dead-letter retention'
			);
			const value = Number(draft.max_payload_value);
			const bytes = draft.max_payload_unit === 'MiB' ? value * 1024 * 1024 : value * 1024;
			if (draft.max_payload_value.trim() === '' || !Number.isInteger(value) || value <= 0) {
				e.max_payload_value = 'Use a whole number for Max payload.';
			} else if (bytes < 16 * 1024 || bytes > 10 * 1024 * 1024) {
				e.max_payload_value = 'Max payload must be between 16 KiB and 10 MiB.';
			} else {
				e.max_payload_value = null;
			}
			e.ingress_rate_limit_rpm = validateInt(
				draft.ingress_rate_limit_rpm,
				0,
				1000000,
				'Ingress rate limit'
			);
		} else if (id === 'delivery') {
			e.request_timeout_s = validateInt(draft.request_timeout_s, 1, 60, 'Request timeout');
			e.max_attempts = validateInt(draft.max_attempts, 1, 12, 'Max attempts');
			e.base_delay_s = validateInt(draft.base_delay_s, 1, 300, 'Base delay');
			e.max_delay_s = validateInt(draft.max_delay_s, 30, 86400, 'Max delay');
			e.concurrent_deliveries = validateInt(
				draft.concurrent_deliveries,
				1,
				128,
				'Concurrent deliveries'
			);
			if (
				!e.base_delay_s &&
				!e.max_delay_s &&
				Number(draft.base_delay_s) > Number(draft.max_delay_s)
			) {
				e.max_delay_s = 'Max delay must be at least the base delay.';
			}
		} else if (id === 'signing') {
			const headerRe = /^[A-Za-z0-9-]{1,64}$/;
			e.signature_header = headerRe.test(draft.signature_header.trim())
				? null
				: 'Header names can use letters, numbers, and hyphens.';
			e.timestamp_header = headerRe.test(draft.timestamp_header.trim())
				? null
				: 'Header names can use letters, numbers, and hyphens.';
			if (
				!e.signature_header &&
				!e.timestamp_header &&
				draft.signature_header.trim().toLowerCase() === draft.timestamp_header.trim().toLowerCase()
			) {
				e.timestamp_header = 'Signature and timestamp headers must be different.';
			}
			e.signature_tolerance_s = validateInt(
				draft.signature_tolerance_s,
				30,
				3600,
				'Signature tolerance'
			);
			e.rotation_grace_minutes = validateInt(
				draft.rotation_grace_minutes,
				0,
				1440,
				'Rotation grace'
			);
		}
		return e;
	}

	function buildPatch(id: SectionId): Partial<Settings> {
		if (id === 'instance') {
			return { base_url: draft.base_url.trim().replace(/\/+$/, '') };
		}
		if (id === 'retention') {
			const value = Number(draft.max_payload_value);
			return {
				event_retention_days: Number(draft.event_retention_days),
				dead_letter_retention_days: Number(draft.dead_letter_retention_days),
				max_payload_bytes: draft.max_payload_unit === 'MiB' ? value * 1024 * 1024 : value * 1024,
				ingress_rate_limit_rpm: Number(draft.ingress_rate_limit_rpm)
			};
		}
		if (id === 'delivery') {
			return {
				request_timeout_ms: Number(draft.request_timeout_s) * 1000,
				max_attempts: Number(draft.max_attempts),
				base_delay_ms: Number(draft.base_delay_s) * 1000,
				max_delay_ms: Number(draft.max_delay_s) * 1000,
				honor_retry_after: draft.honor_retry_after,
				concurrent_deliveries: Number(draft.concurrent_deliveries),
				allow_http_destinations: draft.allow_http_destinations
			};
		}
		return {
			signature_header: draft.signature_header.trim(),
			timestamp_header: draft.timestamp_header.trim(),
			signature_tolerance_s: Number(draft.signature_tolerance_s),
			rotation_grace_minutes: Number(draft.rotation_grace_minutes),
			require_signing_secret: draft.require_signing_secret
		};
	}

	async function save(id: SectionId) {
		if (savingSection) return;
		clearFlash(id);
		const sectionErrors = validateSection(id);
		const firstKey = SECTION_FIELDS[id].find((field) => sectionErrors[field]);
		errors = { ...errors, ...sectionErrors };
		if (firstKey) {
			const el = document.getElementById(FIELD_IDS[firstKey] ?? '');
			el?.focus();
			return;
		}
		savingSection = id;
		saveErrors = { ...saveErrors, [id]: null };
		try {
			const res = await api.settings.update(buildPatch(id));
			settings = res;
			const fresh = draftFromSettings(res);
			const next = { ...draft };
			for (const field of SECTION_FIELDS[id]) {
				// @ts-expect-error indexed assignment across union keys
				next[field] = fresh[field];
			}
			draft = next;
			flashSaved(id);
		} catch (err) {
			saveErrors = { ...saveErrors, [id]: errorMessage(err) };
		} finally {
			savingSection = null;
		}
	}

	// Derived summaries
	let maxPayloadHint = $derived.by(() => {
		const value = Number(draft.max_payload_value);
		if (!Number.isFinite(value) || value <= 0) return 'Between 16 KiB and 10 MiB.';
		const bytes = draft.max_payload_unit === 'MiB' ? value * 1024 * 1024 : value * 1024;
		return `${bytes.toLocaleString('en-US')} bytes. Larger ingress requests receive 413.`;
	});

	let backoffSummary = $derived.by(() => {
		const attempts = Number(draft.max_attempts);
		const base = Number(draft.base_delay_s) * 1000;
		const max = Number(draft.max_delay_s) * 1000;
		if (!Number.isInteger(attempts) || attempts < 1 || !(base > 0) || !(max > 0)) return '';
		if (attempts === 1) return 'Only the first attempt is automatic; no retry waits are scheduled.';
		const waits: string[] = [];
		for (let n = 1; n < attempts; n++) {
			const delay = Math.min(max, base * 2 ** (n - 1));
			waits.push(formatDelay(delay));
		}
		return `Retries wait ${waits.join(', ')}.`;
	});

	function formatDelay(ms: number): string {
		if (ms < 60000) return `${Math.round(ms / 1000)} s`;
		if (ms % 60000 === 0) return `${ms / 60000} min`;
		if (ms >= 3600000 && ms % 3600000 === 0) return `${ms / 3600000} h`;
		return `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;
	}

	let timestampPreview = $derived(formatClock(Date.now(), prefs.timestampDisplay));
	let activeSection = $state('instance');

	// Leave guard: beforeunload + internal link capture.
	function onBeforeUnload(event: BeforeUnloadEvent) {
		if (anyDirty && !allowLeave) {
			event.preventDefault();
			event.returnValue = '';
		}
	}

	onMount(() => {
		window.addEventListener('beforeunload', onBeforeUnload);
		function syncActiveSection() {
			let current = visibleSections[0].id;
			for (const section of visibleSections) {
				const el = document.getElementById(section.id);
				if (el && el.getBoundingClientRect().top <= 160) current = section.id;
			}
			activeSection = current;
		}
		window.addEventListener('scroll', syncActiveSection, { passive: true });
		syncActiveSection();
		function onClickCapture(event: MouseEvent) {
			if (!anyDirty || allowLeave) return;
			if (event.defaultPrevented || event.button !== 0) return;
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const anchor = (event.target as HTMLElement | null)?.closest?.(
				'a[href]'
			) as HTMLAnchorElement | null;
			if (!anchor) return;
			if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
			const href = anchor.getAttribute('href') ?? '';
			if (!href || href.startsWith('#')) return;
			const url = new URL(anchor.href, window.location.href);
			if (url.origin !== window.location.origin) return;
			if (url.pathname === window.location.pathname && url.hash) return;
			event.preventDefault();
			event.stopPropagation();
			pendingHref = url.pathname + url.search + url.hash;
			leaveOpen = true;
		}
		document.addEventListener('click', onClickCapture, true);
		return () => {
			window.removeEventListener('beforeunload', onBeforeUnload);
			window.removeEventListener('scroll', syncActiveSection);
			document.removeEventListener('click', onClickCapture, true);
			for (const timer of Object.values(flashTimers)) clearTimeout(timer);
		};
	});

	async function confirmLeave() {
		const href = pendingHref;
		leaveOpen = false;
		pendingHref = null;
		allowLeave = true;
		if (href) await goto(href);
	}

	function firstDirtyLabel(): string {
		return dirtySections.map((id) => SECTION_TITLES[id]).join(', ');
	}

	let isIos = $derived(
		typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)
	);
	let displayModeStandalone = $derived(pwa.standalone);

	// Account password change
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');
	let passwordBusy = $state(false);
	let passwordError = $state<string | null>(null);
	let passwordSuccess = $state<string | null>(null);
	let passwordFieldError = $state<string | null>(null);
	let currentPasswordError = $derived(
		passwordFieldError && !currentPassword ? passwordFieldError : null
	);
	let newPasswordError = $derived(
		passwordFieldError &&
			(newPassword.length < 12 || (currentPassword.length > 0 && newPassword === currentPassword))
			? passwordFieldError
			: null
	);
	let confirmPasswordError = $derived(
		passwordFieldError && newPassword !== confirmPassword ? passwordFieldError : null
	);

	async function changePassword() {
		if (passwordBusy) return;
		passwordError = null;
		passwordSuccess = null;
		passwordFieldError = null;
		if (!currentPassword) {
			passwordFieldError = 'Enter your current password.';
			document.getElementById('set-current-password')?.focus();
			return;
		}
		if (newPassword.length < 12) {
			passwordFieldError = 'New password must be at least 12 characters.';
			document.getElementById('set-new-password')?.focus();
			return;
		}
		if (newPassword !== confirmPassword) {
			passwordFieldError = 'New password and confirmation do not match.';
			document.getElementById('set-confirm-password')?.focus();
			return;
		}
		if (newPassword === currentPassword) {
			passwordFieldError = 'New password must be different from the current password.';
			document.getElementById('set-new-password')?.focus();
			return;
		}
		passwordBusy = true;
		try {
			const res = await api.session.changePassword(currentPassword, newPassword);
			currentPassword = '';
			newPassword = '';
			confirmPassword = '';
			passwordSuccess =
				res.revoked_sessions > 0
					? `Password changed. ${res.revoked_sessions} other signed-in session${res.revoked_sessions === 1 ? '' : 's'} signed out.`
					: 'Password changed.';
		} catch (err) {
			passwordError = errorMessage(err);
		} finally {
			passwordBusy = false;
		}
	}
</script>

<div class="page">
	<PageHeader
		title="Settings"
		description="Instance, retention, delivery defaults, signing policy, and account. Appearance is stored on this device only."
	/>

	{#if error && !settings}
		<Alert tone="danger" title="Couldn't load settings">
			{error}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => reloadTick++}>Try again</Button>
			{/snippet}
		</Alert>
	{:else if loading && !settings}
		<div class="stack-lg" aria-busy="true">
			<p class="sr-only" role="status">Loading settings…</p>
			{#each Array.from({ length: 4 }) as _, i (i)}
				<div class="panel">
					<div class="panel-body stack">
						<Skeleton width="30%" height="20px" />
						<Skeleton width="100%" height="40px" />
						<Skeleton width="100%" height="40px" />
					</div>
				</div>
			{/each}
		</div>
	{:else if settings}
		<div class="settings-layout">
			<nav class="settings-nav scroll-hidden" aria-label="Settings sections">
				{#each visibleSections as section (section.id)}
					<a
						href="#{section.id}"
						class="settings-nav-link"
						aria-current={activeSection === section.id ? 'location' : undefined}
						onclick={() => (activeSection = section.id)}
					>
						{section.label}
						{#if !['account', 'appearance', 'about'].includes(section.id) && dirtySections.includes(section.id as SectionId)}
							<span class="dirty-dot" aria-label="Unsaved changes"></span>
						{/if}
					</a>
				{/each}
			</nav>

			<div class="settings-forms">
				<!-- Instance -->
				<section id="instance" class="panel settings-section" aria-labelledby="instance-title">
					<div class="panel-head">
						<h2 id="instance-title">Instance</h2>
					</div>
					<form
						class="panel-body stack"
						onsubmit={(e) => {
							e.preventDefault();
							void save('instance');
						}}
						novalidate
					>
						{#if saveErrors.instance}
							<Alert tone="danger" title="Couldn't save">
								{saveErrors.instance} Your changes are still here.
							</Alert>
						{/if}
						<Input
							id="set-base-url"
							label="Base URL"
							type="url"
							inputmode="url"
							placeholder="https://hooks.example.com"
							hint="Used in ingress URLs and snippets. Changing it doesn't move your server."
							autocomplete="off"
							spellcheck={false}
							value={draft.base_url}
							error={errors.base_url}
							oninput={(e) => setDraft('base_url', e.currentTarget.value)}
						/>
						<div class="settings-foot">
							<Button
								type="submit"
								variant="primary"
								busy={savingSection === 'instance'}
								busyLabel="Saving…"
								disabled={!isDirty('instance') || savingSection !== null}
							>
								Save
							</Button>
							<Button
								variant="ghost"
								onclick={() => discard('instance')}
								disabled={!isDirty('instance') || savingSection !== null}
							>
								Discard
							</Button>
							{#if isDirty('instance')}<span class="small muted">Unsaved changes</span>{/if}
							{#if savedFlash.instance}
								<span class="inline-ok small" role="status">
									<Icon name="check-circle" size={15} />
									{saved.instance}
								</span>
							{/if}
						</div>
					</form>
					<div class="panel-body display-pref">
						<div class="form-grid cols-2">
							<fieldset class="field">
								<legend class="field-label">Timestamp display</legend>
								<div class="row">
									<label class="check-row">
										<input
											type="radio"
											name="timestamp-display"
											value="local"
											checked={prefs.timestampDisplay === 'local'}
											onchange={() => prefs.setTimestampDisplay('local')}
										/>
										<span>Local time</span>
									</label>
									<label class="check-row">
										<input
											type="radio"
											name="timestamp-display"
											value="utc"
											checked={prefs.timestampDisplay === 'utc'}
											onchange={() => prefs.setTimestampDisplay('utc')}
										/>
										<span>UTC</span>
									</label>
								</div>
								<p class="field-hint">
									Stored on this device only. Detail views always show the zone. Example:
									<span class="mono">
										{timestampPreview}
										{prefs.timestampDisplay === 'utc' ? 'UTC' : 'local'}
									</span>.
								</p>
							</fieldset>
						</div>
					</div>
				</section>

				<!-- Retention & limits -->
				<section id="retention" class="panel settings-section" aria-labelledby="retention-title">
					<div class="panel-head">
						<h2 id="retention-title">Retention &amp; limits</h2>
					</div>
					<form
						class="panel-body stack"
						onsubmit={(e) => {
							e.preventDefault();
							void save('retention');
						}}
						novalidate
					>
						{#if saveErrors.retention}
							<Alert tone="danger" title="Couldn't save">
								{saveErrors.retention} Your changes are still here.
							</Alert>
						{/if}
						<div class="form-grid cols-2">
							<Input
								id="set-event-retention"
								label="Event retention"
								type="number"
								inputmode="numeric"
								min={1}
								max={365}
								suffix="days"
								hint="1–365 days. Events, deliveries, and attempts are deleted after this window."
								value={draft.event_retention_days}
								error={errors.event_retention_days}
								oninput={(e) => setDraft('event_retention_days', e.currentTarget.value)}
							/>
							<Input
								id="set-dead-retention"
								label="Dead-letter retention"
								type="number"
								inputmode="numeric"
								min={1}
								max={365}
								suffix="days"
								hint="1–365 days. Dead letters keep their event payload until retried, deleted, or expired."
								value={draft.dead_letter_retention_days}
								error={errors.dead_letter_retention_days}
								oninput={(e) => setDraft('dead_letter_retention_days', e.currentTarget.value)}
							/>
							<Field
								label="Max payload"
								for="set-max-payload"
								hint={maxPayloadHint}
								error={errors.max_payload_value}
							>
								<div class="input-group unit-group">
									<input
										id="set-max-payload"
										class="input"
										type="number"
										inputmode="numeric"
										min={1}
										value={draft.max_payload_value}
										aria-invalid={errors.max_payload_value ? 'true' : undefined}
										oninput={(e) => setDraft('max_payload_value', e.currentTarget.value)}
									/>
									<select
										id="set-max-payload-unit"
										class="select unit-select"
										aria-label="Max payload unit"
										value={draft.max_payload_unit}
										onchange={(e) =>
											setDraft('max_payload_unit', e.currentTarget.value as 'KiB' | 'MiB')}
									>
										<option value="KiB">KiB</option>
										<option value="MiB">MiB</option>
									</select>
								</div>
							</Field>
							<Input
								id="set-rate-limit"
								label="Ingress rate limit"
								type="number"
								inputmode="numeric"
								min={0}
								suffix="req/min"
								hint="Requests per minute per endpoint. 0 means unlimited. Exceeding returns 429."
								value={draft.ingress_rate_limit_rpm}
								error={errors.ingress_rate_limit_rpm}
								oninput={(e) => setDraft('ingress_rate_limit_rpm', e.currentTarget.value)}
							/>
						</div>
						<div class="settings-foot">
							<Button
								type="submit"
								variant="primary"
								busy={savingSection === 'retention'}
								busyLabel="Saving…"
								disabled={!isDirty('retention') || savingSection !== null}
							>
								Save
							</Button>
							<Button
								variant="ghost"
								onclick={() => discard('retention')}
								disabled={!isDirty('retention') || savingSection !== null}
							>
								Discard
							</Button>
							{#if isDirty('retention')}<span class="small muted">Unsaved changes</span>{/if}
							{#if savedFlash.retention}
								<span class="inline-ok small" role="status">
									<Icon name="check-circle" size={15} />
									{saved.retention}
								</span>
							{/if}
						</div>
					</form>
				</section>

				<!-- Delivery & retries -->
				<section id="delivery" class="panel settings-section" aria-labelledby="delivery-title">
					<div class="panel-head">
						<h2 id="delivery-title">Delivery &amp; retries</h2>
					</div>
					<form
						class="panel-body stack"
						onsubmit={(e) => {
							e.preventDefault();
							void save('delivery');
						}}
						novalidate
					>
						{#if saveErrors.delivery}
							<Alert tone="danger" title="Couldn't save">
								{saveErrors.delivery} Your changes are still here.
							</Alert>
						{/if}
						<div class="form-grid cols-2">
							<Input
								id="set-timeout"
								label="Request timeout"
								type="number"
								inputmode="numeric"
								min={1}
								max={60}
								suffix="seconds"
								hint="1–60 seconds per delivery attempt."
								value={draft.request_timeout_s}
								error={errors.request_timeout_s}
								oninput={(e) => setDraft('request_timeout_s', e.currentTarget.value)}
							/>
							<Input
								id="set-max-attempts"
								label="Max attempts"
								type="number"
								inputmode="numeric"
								min={1}
								max={12}
								hint="1–12. Includes the first attempt. Manual retries are extra."
								value={draft.max_attempts}
								error={errors.max_attempts}
								oninput={(e) => setDraft('max_attempts', e.currentTarget.value)}
							/>
							<Input
								id="set-base-delay"
								label="Base delay"
								type="number"
								inputmode="numeric"
								min={1}
								max={300}
								suffix="seconds"
								hint="1–300 seconds. The delay before the second automatic attempt."
								value={draft.base_delay_s}
								error={errors.base_delay_s}
								oninput={(e) => setDraft('base_delay_s', e.currentTarget.value)}
							/>
							<Input
								id="set-max-delay"
								label="Max delay"
								type="number"
								inputmode="numeric"
								min={30}
								max={86400}
								suffix="seconds"
								hint="30 s to 24 h (86400 s). Caps computed backoff and Retry-After."
								value={draft.max_delay_s}
								error={errors.max_delay_s}
								oninput={(e) => setDraft('max_delay_s', e.currentTarget.value)}
							/>
							<Input
								id="set-concurrent"
								label="Concurrent deliveries"
								type="number"
								inputmode="numeric"
								min={1}
								max={128}
								hint="1–128 deliveries in flight at once."
								value={draft.concurrent_deliveries}
								error={errors.concurrent_deliveries}
								oninput={(e) => setDraft('concurrent_deliveries', e.currentTarget.value)}
							/>
						</div>
						{#if backoffSummary}
							<p class="small muted">
								{backoffSummary} Backoff adds ±10% jitter. {draft.honor_retry_after
									? 'A valid Retry-After on 429 or 503 overrides the computed delay, capped at Max delay.'
									: ''}
							</p>
						{/if}
						<label class="check-row">
							<input
								type="checkbox"
								id="set-retry-after"
								checked={draft.honor_retry_after}
								onchange={(e) => setDraft('honor_retry_after', e.currentTarget.checked)}
							/>
							<span class="check-text">
								<span>Honor Retry-After</span>
								<span class="check-hint">
									Respect Retry-After headers on 429 and 503 responses, capped at Max delay.
								</span>
							</span>
						</label>
						<label class="check-row">
							<input
								type="checkbox"
								id="set-allow-http"
								checked={draft.allow_http_destinations}
								onchange={(e) => setDraft('allow_http_destinations', e.currentTarget.checked)}
							/>
							<span class="check-text">
								<span>Allow http destinations</span>
								<span class="check-hint">When off, destination URLs must use https://.</span>
							</span>
						</label>
						{#if draft.allow_http_destinations}
							<Alert tone="warning" title="Plain http destinations are allowed">
								Deliveries may target plain http:// URLs on private networks. Use only for local
								services on networks you trust.
							</Alert>
						{/if}
						<div class="settings-foot">
							<Button
								type="submit"
								variant="primary"
								busy={savingSection === 'delivery'}
								busyLabel="Saving…"
								disabled={!isDirty('delivery') || savingSection !== null}
							>
								Save
							</Button>
							<Button
								variant="ghost"
								onclick={() => discard('delivery')}
								disabled={!isDirty('delivery') || savingSection !== null}
							>
								Discard
							</Button>
							{#if isDirty('delivery')}<span class="small muted">Unsaved changes</span>{/if}
							{#if savedFlash.delivery}
								<span class="inline-ok small" role="status">
									<Icon name="check-circle" size={15} />
									{saved.delivery}
								</span>
							{/if}
						</div>
					</form>
				</section>

				<!-- Signing -->
				<section id="signing" class="panel settings-section" aria-labelledby="signing-title">
					<div class="panel-head">
						<h2 id="signing-title">Signing</h2>
						<span class="chip chip-neutral">Algorithm: HMAC-SHA256</span>
					</div>
					<form
						class="panel-body stack"
						onsubmit={(e) => {
							e.preventDefault();
							void save('signing');
						}}
						novalidate
					>
						{#if saveErrors.signing}
							<Alert tone="danger" title="Couldn't save">
								{saveErrors.signing} Your changes are still here.
							</Alert>
						{/if}
						<p class="field-hint">
							Applies to request verification with the PostHook preset and to outbound delivery
							signing. GitHub and Stripe presets use their provider header names.
						</p>
						<div class="form-grid cols-2">
							<Input
								id="set-signature-header"
								label="Signature header"
								mono
								autocomplete="off"
								spellcheck={false}
								hint="Header name for the PostHook preset."
								value={draft.signature_header}
								error={errors.signature_header}
								oninput={(e) => setDraft('signature_header', e.currentTarget.value)}
							/>
							<Input
								id="set-timestamp-header"
								label="Timestamp header"
								mono
								autocomplete="off"
								spellcheck={false}
								hint="Header name for the PostHook and Stripe-style presets."
								value={draft.timestamp_header}
								error={errors.timestamp_header}
								oninput={(e) => setDraft('timestamp_header', e.currentTarget.value)}
							/>
							<Input
								id="set-tolerance"
								label="Signature tolerance"
								type="number"
								inputmode="numeric"
								min={30}
								max={3600}
								suffix="seconds"
								hint="30–3600 seconds. Signed timestamps outside this window are rejected."
								value={draft.signature_tolerance_s}
								error={errors.signature_tolerance_s}
								oninput={(e) => setDraft('signature_tolerance_s', e.currentTarget.value)}
							/>
							<Input
								id="set-grace"
								label="Rotation grace"
								type="number"
								inputmode="numeric"
								min={0}
								max={1440}
								suffix="minutes"
								hint="The previous secret stays valid this long after rotation. Set 0 to disable."
								value={draft.rotation_grace_minutes}
								error={errors.rotation_grace_minutes}
								oninput={(e) => setDraft('rotation_grace_minutes', e.currentTarget.value)}
							/>
						</div>
						<label class="check-row">
							<input
								type="checkbox"
								id="set-require-secret"
								checked={draft.require_signing_secret}
								onchange={(e) => setDraft('require_signing_secret', e.currentTarget.checked)}
							/>
							<span class="check-text">
								<span>Require signing secrets on new destinations</span>
								<span class="check-hint">
									New destinations must have a signing secret. Existing unsigned destinations keep
									working.
								</span>
							</span>
						</label>
						<div class="settings-foot">
							<Button
								type="submit"
								variant="primary"
								busy={savingSection === 'signing'}
								busyLabel="Saving…"
								disabled={!isDirty('signing') || savingSection !== null}
							>
								Save
							</Button>
							<Button
								variant="ghost"
								onclick={() => discard('signing')}
								disabled={!isDirty('signing') || savingSection !== null}
							>
								Discard
							</Button>
							{#if isDirty('signing')}<span class="small muted">Unsaved changes</span>{/if}
							{#if savedFlash.signing}
								<span class="inline-ok small" role="status">
									<Icon name="check-circle" size={15} />
									{saved.signing}
								</span>
							{/if}
						</div>
					</form>
				</section>

				{#if session.state === 'signed_in'}
					<!-- Account -->
					<section id="account" class="panel settings-section" aria-labelledby="account-title">
						<div class="panel-head">
							<h2 id="account-title">Account</h2>
						</div>
						<form
							class="panel-body stack"
							onsubmit={(e) => {
								e.preventDefault();
								void changePassword();
							}}
							novalidate
						>
							<p class="small muted">
								Signed in as <span class="mono">{session.user?.username ?? 'owner'}</span>. Changing
								your password signs out other sessions but keeps this one signed in.
							</p>
							{#if passwordError}
								<Alert tone="danger" title="Couldn't change password">{passwordError}</Alert>
							{/if}
							{#if passwordSuccess}
								<span class="inline-ok small" role="status">
									<Icon name="check-circle" size={15} />
									{passwordSuccess}
								</span>
							{/if}
							<div class="form-grid cols-2">
								<PasswordInput
									id="set-current-password"
									label="Current password"
									autocomplete="current-password"
									bind:value={currentPassword}
									error={currentPasswordError}
									oninput={() => {
										passwordFieldError = null;
										passwordError = null;
										passwordSuccess = null;
									}}
								/>
								<PasswordInput
									id="set-new-password"
									label="New password"
									hint="At least 12 characters."
									autocomplete="new-password"
									bind:value={newPassword}
									error={newPasswordError}
									oninput={() => {
										passwordFieldError = null;
										passwordError = null;
										passwordSuccess = null;
									}}
								/>
								<PasswordInput
									id="set-confirm-password"
									label="Confirm new password"
									autocomplete="new-password"
									bind:value={confirmPassword}
									error={confirmPasswordError}
									oninput={() => {
										passwordFieldError = null;
										passwordError = null;
										passwordSuccess = null;
									}}
								/>
							</div>
							<div class="settings-foot">
								<Button
									type="submit"
									variant="primary"
									busy={passwordBusy}
									busyLabel="Changing…"
									disabled={!currentPassword || !newPassword || !confirmPassword}
								>
									Change password
								</Button>
							</div>
						</form>
					</section>
				{/if}

				<!-- Appearance -->
				<section id="appearance" class="panel settings-section" aria-labelledby="appearance-title">
					<div class="panel-head">
						<h2 id="appearance-title">Appearance</h2>
					</div>
					<div class="panel-body stack">
						<fieldset class="field">
							<legend class="field-label">Theme</legend>
							<ThemeControl name="settings-theme" layout="seg" />
							<p class="field-hint">Applies immediately and is stored on this device only.</p>
						</fieldset>
						<label class="check-row">
							<input
								type="checkbox"
								checked={prefs.listShortcuts}
								onchange={(e) => prefs.setListShortcuts(e.currentTarget.checked)}
							/>
							<span class="check-text">
								<span>List shortcuts</span>
								<span class="check-hint">
									j/k/x/r work while focus is inside a list. Turn off to disable.
								</span>
							</span>
						</label>
						<p class="field-hint">Motion follows your system's reduced-motion setting.</p>
						<div>
							<Button variant="secondary" size="sm" onclick={() => (shortcutsOpen = true)}>
								<Icon name="command" size={14} /> View keyboard shortcuts
							</Button>
						</div>
					</div>
				</section>

				<!-- About -->
				<section id="about" class="panel settings-section" aria-labelledby="about-title">
					<div class="panel-head">
						<h2 id="about-title">About</h2>
					</div>
					<div class="panel-body stack">
						<dl class="dl-grid cols-2">
							<div class="dl-item">
								<dt>Version</dt>
								<dd>PostHook 0.1.0 · console 0.1.0</dd>
							</div>
							<div class="dl-item">
								<dt>Storage</dt>
								<dd>Local SQLite on your PostHook server. No third-party requests.</dd>
							</div>
						</dl>

						<div class="stack-sm">
							<h3 class="section-title">Updates</h3>
							{#if pwa.updateReady}
								<Alert tone="info" title="A new version is ready.">
									Reload to use the latest console. Unsaved form changes are only kept if this page
									isn't reloaded.
									{#snippet actions()}
										<Button variant="primary" size="sm" onclick={() => pwa.reloadForUpdate()}>
											Reload
										</Button>
									{/snippet}
								</Alert>
							{:else if pwa.supported}
								<p class="small muted">PostHook is up to date.</p>
								<div>
									<Button variant="secondary" size="sm" onclick={() => pwa.checkForUpdate()}>
										Check for updates
									</Button>
								</div>
							{:else}
								<p class="small muted">
									The installable shell and update checks are available when the console is served
									over HTTPS in a production build.
								</p>
							{/if}
						</div>

						<div class="stack-sm">
							<h3 class="section-title">Install app</h3>
							{#if displayModeStandalone}
								<p class="small muted">
									PostHook is installed on this device and running as an app.
								</p>
							{:else if pwa.installAvailable}
								<Button variant="secondary" size="sm" onclick={() => pwa.promptInstall()}>
									<Icon name="download" size={14} /> Install app
								</Button>
							{:else if isIos}
								<p class="small muted">
									In Safari, tap Share, then Add to Home Screen. The installed app opens the console
									full screen.
								</p>
							{:else}
								<p class="small muted">
									Use your browser's Install app option (in the address bar or menu) to add PostHook
									to this device.
								</p>
							{/if}
						</div>
					</div>
				</section>
			</div>
		</div>
	{/if}
</div>

<ConfirmDialog
	bind:open={leaveOpen}
	title="Leave without saving?"
	body={`Your changes to ${firstDirtyLabel() || 'Settings'} weren't saved.`}
	confirmLabel="Leave page"
	cancelLabel="Stay"
	busyLabel="Leaving…"
	tone="danger"
	onclose={() => {
		leaveOpen = false;
		pendingHref = null;
	}}
	onconfirm={confirmLeave}
/>

<ShortcutsDialog bind:open={shortcutsOpen} onclose={() => (shortcutsOpen = false)} />

<style>
	.settings-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-5);
		align-items: start;
		max-width: 1040px;
	}

	.settings-nav {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-1);
	}

	.settings-nav-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-height: var(--control-md);
		padding: 0 var(--space-3);
		border-radius: var(--radius-control);
		color: var(--color-ink-soft);
		text-decoration: none;
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		line-height: var(--leading-sm);
	}

	.settings-nav-link:hover {
		background: var(--color-hover);
		color: var(--color-ink);
	}

	.settings-nav-link[aria-current='location'] {
		background: var(--color-accent-soft);
		color: var(--color-accent-soft-ink);
	}

	.dirty-dot {
		width: 6px;
		height: 6px;
		border-radius: var(--radius-pill);
		background: var(--color-accent);
		flex: 0 0 auto;
	}

	.settings-forms {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		max-width: var(--layout-form-max);
		min-width: 0;
	}

	.settings-section {
		scroll-margin-top: 24px;
	}

	@media (min-width: 1024px) {
		.settings-layout {
			grid-template-columns: 196px minmax(0, 1fr);
			gap: var(--space-6);
		}

		.settings-nav {
			display: flex;
			flex-direction: column;
			gap: var(--space-half);
			position: sticky;
			top: 24px;
		}
	}

	.display-pref {
		border-top: 1px solid var(--color-hairline);
		background: var(--color-canvas);
		border-radius: 0 0 var(--radius-surface) var(--radius-surface);
	}

	.settings-foot {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	.unit-group {
		gap: 0;
	}

	.unit-group > .input {
		border-start-end-radius: 0;
		border-end-end-radius: 0;
	}

	.unit-select {
		flex: 0 0 auto;
		width: auto;
		min-width: 5.5rem;
		border-inline-start: 0;
		border-start-start-radius: 0;
		border-end-start-radius: 0;
		padding-right: 32px;
		background-position: right var(--space-2) center;
		background-size: 14px 14px;
	}
</style>
