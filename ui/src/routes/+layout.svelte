<script lang="ts">
	import '@fontsource/barlow/latin-400.css';
	import '@fontsource/barlow/latin-500.css';
	import '@fontsource/barlow/latin-600.css';
	import '@fontsource/ibm-plex-mono/latin-400.css';
	import '@fontsource/ibm-plex-mono/latin-500.css';
	import '../app.css';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { setUnauthorizedHandler } from '#lib/api/client.ts';
	import ToastRegion from '#lib/components/ToastRegion.svelte';
	import { prefs } from '#lib/stores/prefs.svelte.ts';
	import { pwa } from '#lib/stores/pwa.svelte.ts';
	import { session } from '#lib/stores/session.svelte.ts';

	let { children } = $props();

	onMount(() => {
		prefs.init();
		pwa.init();
		setUnauthorizedHandler(() => {
			if (session.state === 'public') return;
			session.expire();
			const path = page.url.pathname;
			if (path === '/login' || path === '/setup') return;
			const next = path + page.url.search;
			void goto(`/login?next=${encodeURIComponent(next)}&expired=1`, { replace: true });
		});
		return () => setUnauthorizedHandler(null);
	});
</script>

{@render children()}
<ToastRegion />
