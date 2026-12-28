<script lang="ts">
	import { page } from '$app/state';
	import Brand from '#lib/components/Brand.svelte';
	import Button from '#lib/components/Button.svelte';
	import ThemeControl from '#lib/components/ThemeControl.svelte';

	let status = $derived(page.error?.status ?? 500);
	let heading = $derived(
		status === 404
			? 'Page not found'
			: status === 403
				? "You don't have access to that."
				: status === 503 || status === 0
					? "The server didn't respond."
					: "The server couldn't load this."
	);
	let detail = $derived(
		status === 404
			? "That page doesn't exist, or it was moved."
			: status === 503 || status === 0
				? 'Check that your PostHook server is running and your connection works, then try again.'
				: 'Try again. If it keeps failing, check the PostHook server log.'
	);
</script>

<svelte:head><title>{heading} · PostHook</title></svelte:head>

<div class="auth-shell">
	<Brand wordmark size={32} href="/" />
	<main class="auth-card" id="main">
		<p class="eyebrow">Error {status}</p>
		<h1 class="auth-title">{heading}</h1>
		<p class="muted">{detail}</p>
		<div class="form-actions">
			<Button variant="primary" onclick={() => window.location.reload()}>Try again</Button>
			<Button variant="secondary" href="/">Go to Overview</Button>
		</div>
	</main>
	<div class="auth-footer">
		<ThemeControl name="error-theme" />
	</div>
</div>
