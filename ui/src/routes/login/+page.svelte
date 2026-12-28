<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { errorMessage, toApiError } from '#lib/api/client.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Brand from '#lib/components/Brand.svelte';
	import Button from '#lib/components/Button.svelte';
	import Input from '#lib/components/Input.svelte';
	import PasswordInput from '#lib/components/PasswordInput.svelte';
	import ThemeControl from '#lib/components/ThemeControl.svelte';
	import { safeNext } from '#lib/format.ts';
	import { session } from '#lib/stores/session.svelte.ts';
	import { setTitle } from '#lib/title.ts';

	setTitle('Sign in');

	let username = $state('');
	let password = $state('');
	let busy = $state(false);
	let formError = $state<string | null>(null);
	let usernameError = $state<string | null>(null);
	let passwordError = $state<string | null>(null);

	let next = $derived(safeNext(page.url.searchParams.get('next')));
	let expiredNotice = $derived(page.url.searchParams.get('expired') === '1' || session.expired);

	onMount(() => {
		let cancelled = false;
		async function init() {
			const state = await session.ready();
			if (cancelled) return;
			if (state === 'signed_in' || state === 'public') {
				await goto(next, { replace: true });
			} else if (state === 'setup_required') {
				await goto('/setup', { replace: true });
			}
		}
		void init();
		return () => {
			cancelled = true;
		};
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		formError = null;
		usernameError = !username.trim() ? 'Enter your username.' : null;
		passwordError = !password ? 'Enter your password.' : null;
		if (usernameError || passwordError) {
			document.getElementById(usernameError ? 'login-username' : 'login-password')?.focus();
			return;
		}
		busy = true;
		try {
			await session.login(username.trim(), password);
			password = '';
			await goto(next, { replace: true });
		} catch (err) {
			const apiErr = toApiError(err);
			if (apiErr.status === 401 || apiErr.status === 400) {
				formError = "That username and password don't match.";
				password = '';
				document.getElementById('login-password')?.focus();
			} else if (apiErr.status === 429) {
				formError = 'Too many sign-in attempts. Try again in 60 seconds.';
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

<svelte:head><title>Sign in · Posthook</title></svelte:head>

<div class="auth-shell">
	<Brand wordmark size={32} />
	<main class="auth-card" id="main">
		<h1 class="auth-title">Sign in to your Posthook instance.</h1>

		{#if expiredNotice}
			<Alert tone="info">Your session ended. Sign in again to continue.</Alert>
		{/if}
		{#if formError}
			<Alert tone="danger">{formError}</Alert>
		{/if}

		<form class="stack" onsubmit={submit} novalidate>
			<Input
				id="login-username"
				label="Username"
				autocomplete="username"
				spellcheck={false}
				bind:value={username}
				error={usernameError}
				oninput={() => {
					usernameError = null;
					formError = null;
				}}
			/>
			<PasswordInput
				id="login-password"
				label="Password"
				autocomplete="current-password"
				bind:value={password}
				error={passwordError}
				oninput={() => {
					passwordError = null;
					formError = null;
				}}
			/>
			<Button type="submit" variant="primary" size="lg" block {busy} busyLabel="Signing in…">
				Sign in
			</Button>
		</form>
	</main>
	<footer class="auth-footer">
		<p>Forgot password? Run <code>posthook reset-password</code> on the server.</p>
		<ThemeControl name="login-theme" />
	</footer>
</div>
