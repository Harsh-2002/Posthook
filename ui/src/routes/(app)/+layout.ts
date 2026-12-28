import { error, redirect } from '@sveltejs/kit';
import { session } from '#lib/stores/session.svelte.ts';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ url }) => {
	const state = await session.ready();
	if (state === 'unknown') {
		error(503, "The server didn't respond. Check your connection and try again.");
	}
	if (state === 'setup_required') {
		redirect(307, '/setup');
	}
	if (state === 'signed_out') {
		const next = url.pathname + url.search;
		const params = new URLSearchParams({ next });
		if (session.expired) params.set('expired', '1');
		redirect(307, `/login?${params.toString()}`);
	}
	return { user: session.user };
};
