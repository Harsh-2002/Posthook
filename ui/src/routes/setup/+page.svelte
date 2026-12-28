<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { errorMessage, toApiError } from '#lib/api/client.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Brand from '#lib/components/Brand.svelte';
	import Button from '#lib/components/Button.svelte';
	import Input from '#lib/components/Input.svelte';
	import PasswordInput from '#lib/components/PasswordInput.svelte';
	import ThemeControl from '#lib/components/ThemeControl.svelte';
	import { session } from '#lib/stores/session.svelte.ts';
	import { setTitle } from '#lib/title.ts';
	import { validatePassword, validateSetupToken, validateUsername } from '#lib/validation.ts';

	setTitle('Create the owner account');

	let checking = $state(true);
	let checkError = $state<string | null>(null);
	let setupToken = $state('');
	let username = $state('');
	let password = $state('');
	let confirm = $state('');
	let errors = $state<{ token?: string; username?: string; password?: string; confirm?: string }>(
		{}
	);
	let formError = $state<string | null>(null);
	let setupClosed = $state(false);
	let busy = $state(false);

	async function check() {
		checking = true;
		checkError = null;
		const state = await session.ready();
		if (state === 'signed_in' || state === 'public') {
			await goto('/', { replace: true });
			return;
		}
		if (state === 'signed_out') {
			await goto('/login', { replace: true });
			return;
		}
		if (state === 'unknown') {
			checkError = "Couldn't reach the server. Check your connection and try again.";
			checking = false;
			return;
		}
		checking = false;
	}

	onMount(() => {
		void check();
	});

	function validate(): boolean {
		const next: typeof errors = {};
		next.token = validateSetupToken(setupToken) ?? undefined;
		next.username = validateUsername(username) ?? undefined;
		next.password = validatePassword(password) ?? undefined;
		next.confirm = confirm !== password ? 'Passwords do not match.' : undefined;
		errors = next;
		const first = (['token', 'username', 'password', 'confirm'] as const).find((k) => next[k]);
		if (first) {
			document.getElementById(`setup-${first}`)?.focus();
			return false;
		}
		return true;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		formError = null;
		setupClosed = false;
		if (!validate()) return;
		busy = true;
		try {
			await session.setup(setupToken, username.trim(), password);
			setupToken = '';
			password = '';
			confirm = '';
			await goto('/', { replace: true });
		} catch (err) {
			const apiErr = toApiError(err);
			if (
				apiErr.status === 409 ||
				apiErr.code === 'setup_complete' ||
				apiErr.code === 'already_setup'
			) {
				setupClosed = true;
				formError = 'Setup is already complete. Sign in instead.';
			} else if (apiErr.status === 429) {
				formError = 'Too many attempts. Try again in 60 seconds.';
			} else if (apiErr.status === 401 || apiErr.status === 403 || apiErr.status === 400) {
				formError =
					apiErr.message && apiErr.code !== 'http_error'
						? apiErr.message
						: "That setup token doesn't match. Copy it from the server log and try again.";
			} else if (apiErr.code === 'network' || apiErr.status === 0) {
				formError = "Couldn't reach the server. Check your connection and try again.";
			} else {
				formError = errorMessage(err);
			}
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Create the owner account · Posthook</title></svelte:head>

<div class="auth-shell">
	<Brand wordmark size={32} />
	<main class="auth-card" id="main">
		{#if checking}
			<p class="muted" role="status">Checking setup status…</p>
		{:else if checkError}
			<Alert tone="danger" title="Couldn't check setup status">{checkError}</Alert>
			<div class="form-actions">
				<Button variant="primary" onclick={check}>Try again</Button>
			</div>
		{:else}
			<div class="stack-sm">
				<h1 class="auth-title">Create the owner account</h1>
				<p class="muted">Set up the single owner account for this Posthook instance.</p>
			</div>

			{#if formError}
				<Alert tone={setupClosed ? 'info' : 'danger'}>
					{formError}
					{#if setupClosed}
						<a href="/login">Go to sign in</a>
					{/if}
				</Alert>
			{/if}

			<form class="stack" onsubmit={submit} novalidate>
				<Input
					id="setup-token"
					label="Setup token"
					hint="Find the setup token in the Posthook server log from first start."
					mono
					autocomplete="off"
					spellcheck={false}
					bind:value={setupToken}
					error={errors.token}
					oninput={() => (errors.token = undefined)}
				/>
				<Input
					id="setup-username"
					label="Username"
					hint="3–32 lowercase letters, numbers, dots, dashes, or underscores."
					autocomplete="username"
					spellcheck={false}
					bind:value={username}
					error={errors.username}
					oninput={() => (errors.username = undefined)}
				/>
				<PasswordInput
					id="setup-password"
					label="Password"
					hint="At least 12 characters. A passphrase works well."
					autocomplete="new-password"
					bind:value={password}
					error={errors.password}
					oninput={() => (errors.password = undefined)}
				/>
				<PasswordInput
					id="setup-confirm"
					label="Confirm password"
					autocomplete="new-password"
					bind:value={confirm}
					error={errors.confirm}
					oninput={() => (errors.confirm = undefined)}
				/>
				<Button
					type="submit"
					variant="primary"
					size="lg"
					block
					{busy}
					busyLabel="Creating account…"
				>
					Create account
				</Button>
			</form>
		{/if}
	</main>
	<footer class="auth-footer">
		<p>Setup closes permanently once the owner exists.</p>
		<ThemeControl name="setup-theme" />
	</footer>
</div>
