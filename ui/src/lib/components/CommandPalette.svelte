<script lang="ts">
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import { api } from '../api/client.ts';
	import { copyText } from '../download.ts';
	import { hostOf } from '../format.ts';
	import { prefs } from '../stores/prefs.svelte.ts';
	import { session } from '../stores/session.svelte.ts';
	import { toasts } from '../stores/toasts.svelte.ts';
	import type { Destination, Endpoint, EventSummary } from '../types.ts';
	import Button from './Button.svelte';
	import Dialog from './Dialog.svelte';
	import Icon from './Icon.svelte';

	interface Props {
		open: boolean;
		onclose: () => void;
		onopenShortcuts: () => void;
		onsignout: () => void | Promise<void>;
	}
	let { open = $bindable(), onclose, onopenShortcuts, onsignout }: Props = $props();

	interface Entry {
		key: string;
		group: string;
		label: string;
		sub?: string;
		icon: string;
		hint?: string;
		subMono?: boolean;
		labelMono?: boolean;
		href?: string;
		run?: () => void | Promise<void>;
		index: number;
	}

	type RawEntry = Omit<Entry, 'index' | 'group'>;

	interface Group {
		title: string;
		id: string;
		entries: Entry[];
	}

	const pages = [
		{
			label: 'Overview',
			sub: '24-hour signals and live events',
			icon: 'overview',
			href: '/'
		},
		{
			label: 'Endpoints',
			sub: 'Ingress URLs and request verification',
			icon: 'endpoints',
			href: '/endpoints'
		},
		{
			label: 'Deliveries',
			sub: 'Outbound deliveries, attempts, and retries',
			icon: 'deliveries',
			href: '/deliveries'
		},
		{
			label: 'Dead letters',
			sub: 'Failed deliveries to retry or remove',
			icon: 'dead-letters',
			href: '/dead-letters'
		},
		{
			label: 'Destinations',
			sub: 'Reusable outbound targets',
			icon: 'destinations',
			href: '/destinations'
		},
		{
			label: 'API keys',
			sub: 'Bearer tokens for scripts and agents',
			icon: 'api-keys',
			href: '/api-keys'
		},
		{
			label: 'Audit log',
			sub: 'Operator action history',
			icon: 'clock',
			href: '/audit'
		},
		{
			label: 'Settings',
			sub: 'Instance, retention, delivery, signing, appearance',
			icon: 'settings',
			href: '/settings'
		}
	];

	let query = $state('');
	let activeIndex = $state(0);
	let endpoints = $state.raw<Endpoint[]>([]);
	let destinations = $state.raw<Destination[]>([]);
	let events = $state.raw<EventSummary[]>([]);
	let baseUrl = $state('');
	let loadingData = false;
	let eventsLoading = $state(false);
	let eventsGen = 0;
	let dataGen = 0;
	let busy = false;
	let inputEl: HTMLInputElement | undefined;
	let publicMode = $derived(session.state === 'public');

	const actions = $derived.by(() => {
		const list: {
			key: string;
			label: string;
			sub: string;
			icon: string;
			href?: string;
			run?: () => void | Promise<void>;
		}[] = [
			{
				key: 'act-new-endpoint',
				label: 'New endpoint',
				sub: 'Create an ingress URL',
				icon: 'plus',
				href: '/endpoints?new=1'
			},
			{
				key: 'act-new-destination',
				label: 'Add destination',
				sub: 'Create an outbound target',
				icon: 'destinations',
				href: '/destinations/new'
			},
			{
				key: 'act-new-key',
				label: 'Create API key',
				sub: 'Issue a scoped bearer token',
				icon: 'api-keys',
				href: '/api-keys?new=1'
			},
			{
				key: 'act-copy-base',
				label: 'Copy base URL',
				sub: 'Copy the instance origin used in snippets',
				icon: 'link',
				run: async () => {
					const value = baseUrl || window.location.origin;
					if (await copyText(value)) {
						toasts.success('Base URL copied.');
					} else {
						toasts.push('Could not copy the base URL. Copy it from Settings → Instance.', 'info');
					}
				}
			},
			{
				key: 'act-theme',
				label: `Switch to ${prefs.resolved === 'dark' ? 'light' : 'dark'} theme`,
				sub: 'Toggle the console appearance on this device',
				icon: prefs.resolved === 'dark' ? 'sun' : 'moon',
				run: () => {
					prefs.setTheme(prefs.resolved === 'dark' ? 'light' : 'dark');
				}
			},
			{
				key: 'act-shortcuts',
				label: 'Keyboard shortcuts',
				sub: 'Global, list, and viewer keys',
				icon: 'command',
				run: () => {
					open = false;
					onopenShortcuts();
				}
			}
		];
		if (!publicMode) {
			list.push({
				key: 'act-signout',
				label: 'Sign out',
				sub: 'End this browser session',
				icon: 'logout',
				run: async () => {
					await onsignout();
				}
			});
		}
		return list;
	});

	let groups = $derived.by<Group[]>(() => {
		const needle = query.trim().toLowerCase();
		const matches = (...parts: (string | null | undefined)[]) =>
			!needle || parts.some((part) => part?.toLowerCase().includes(needle));
		const raw: { title: string; id: string; items: RawEntry[] }[] = [];

		const pageItems: RawEntry[] = pages
			.filter((page) => matches(page.label, page.sub))
			.map((page) => ({
				key: `page-${page.href}`,
				label: page.label,
				sub: page.sub,
				icon: page.icon,
				href: page.href,
				hint: page.href
			}));
		if (pageItems.length) raw.push({ title: 'Go to', id: 'group-pages', items: pageItems });

		const actionItems: RawEntry[] = actions
			.filter((action) => matches(action.label, action.sub))
			.map((action) => ({ ...action }));
		if (actionItems.length) raw.push({ title: 'Actions', id: 'group-actions', items: actionItems });

		const endpointLimit = needle ? 6 : 4;
		const endpointItems: RawEntry[] = endpoints
			.filter((ep) => matches(ep.name, ep.slug))
			.slice(0, endpointLimit)
			.map((ep) => ({
				key: `ep-${ep.id}`,
				label: ep.name,
				sub: ep.paused ? `/${ep.slug} · Paused` : `/${ep.slug}`,
				icon: 'endpoints',
				href: `/endpoints/${ep.id}`,
				subMono: true,
				hint: `${ep.event_count} ${ep.event_count === 1 ? 'event' : 'events'}`
			}));
		if (endpointItems.length) {
			raw.push({ title: 'Endpoints', id: 'group-endpoints', items: endpointItems });
		}

		const destinationLimit = needle ? 6 : 4;
		const destinationItems: RawEntry[] = destinations
			.filter((dest) => matches(dest.name, dest.url))
			.slice(0, destinationLimit)
			.map((dest) => ({
				key: `dest-${dest.id}`,
				label: dest.name,
				sub: hostOf(dest.url),
				icon: 'destinations',
				href: `/destinations/${dest.id}`,
				subMono: true
			}));
		if (destinationItems.length) {
			raw.push({ title: 'Destinations', id: 'group-destinations', items: destinationItems });
		}

		if (events.length) {
			const eventItems: RawEntry[] = events.slice(0, 5).map((ev) => ({
				key: `event-${ev.id}`,
				label: ev.path || '/',
				sub: `${ev.method} · ${ev.endpoint_name} · ${ev.id}`,
				icon: 'inbox',
				href: `/events/${ev.id}`,
				labelMono: true
			}));
			raw.push({ title: 'Events', id: 'group-events', items: eventItems });
		}

		let nextIndex = 0;
		return raw.map((group) => ({
			title: group.title,
			id: group.id,
			entries: group.items.map((item) => ({
				...item,
				group: group.title,
				index: nextIndex++
			}))
		}));
	});

	let flatEntries = $derived(groups.flatMap((group) => group.entries));
	let activeEntry = $derived(flatEntries[activeIndex]);

	$effect(() => {
		if (flatEntries.length === 0) {
			if (activeIndex !== 0) activeIndex = 0;
		} else if (activeIndex >= flatEntries.length) {
			activeIndex = 0;
		}
	});

	$effect(() => {
		if (open) {
			query = '';
			activeIndex = 0;
			events = [];
			eventsLoading = false;
			void tick().then(() => inputEl?.focus());
			if (!loadingData) {
				void loadData();
			}
		} else {
			query = '';
			events = [];
			eventsLoading = false;
			busy = false;
		}
	});

	async function loadData() {
		const gen = ++dataGen;
		loadingData = true;
		try {
			const [eps, dst, settings] = await Promise.all([
				api.endpoints.list().catch(() => null),
				api.destinations.list().catch(() => null),
				api.settings.get().catch(() => null)
			]);
			if (gen !== dataGen) return;
			if (eps) endpoints = eps.data;
			if (dst) destinations = dst.data;
			if (settings) baseUrl = settings.base_url;
		} finally {
			if (gen === dataGen) loadingData = false;
		}
	}

	$effect(() => {
		const term = query.trim();
		const gen = ++eventsGen;
		if (!open || term.length < 2) {
			events = [];
			eventsLoading = false;
			return;
		}
		eventsLoading = true;
		const timer = setTimeout(() => {
			void (async () => {
				try {
					const res = await api.events.list({ q: term, limit: 5 });
					if (gen !== eventsGen) return;
					events = res.data;
				} catch {
					if (gen !== eventsGen) return;
					events = [];
				} finally {
					if (gen === eventsGen) eventsLoading = false;
				}
			})();
		}, 180);
		return () => clearTimeout(timer);
	});

	function optionId(index: number): string {
		return `palette-option-${index}`;
	}

	function setActive(index: number) {
		activeIndex = index;
		void tick().then(() => {
			const el = document.getElementById(optionId(index));
			el?.scrollIntoView({ block: 'nearest' });
		});
	}

	async function runEntry(entry: Entry | undefined) {
		if (!entry || busy) return;
		busy = true;
		try {
			if (entry.run) {
				await entry.run();
			} else if (entry.href) {
				open = false;
				await goto(entry.href);
				return;
			}
		} finally {
			open = false;
			busy = false;
		}
	}

	function onInput(event: Event) {
		query = (event.currentTarget as HTMLInputElement).value;
		activeIndex = 0;
	}

	function onInputKeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		const count = flatEntries.length;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (count > 0) setActive((activeIndex + 1) % count);
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (count > 0) setActive((activeIndex - 1 + count) % count);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			void runEntry(activeEntry);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			open = false;
		}
	}

	function closePalette() {
		open = false;
	}
</script>

<Dialog bind:open title="Jump to" size="md" {onclose}>
	<div class="palette">
		<div class="palette-search">
			<label class="sr-only" for="palette-input">
				Search pages, actions, endpoints, and events
			</label>
			<Icon name="search" size={16} />
			<input
				bind:this={inputEl}
				id="palette-input"
				class="input palette-input"
				type="text"
				role="combobox"
				aria-expanded="true"
				aria-autocomplete="list"
				aria-controls="palette-list"
				aria-activedescendant={activeEntry ? optionId(activeEntry.index) : undefined}
				placeholder="Search or jump to…"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				enterkeyhint="go"
				value={query}
				oninput={onInput}
				onkeydown={onInputKeydown}
			/>
		</div>

		{#if flatEntries.length > 0}
			<div id="palette-list" class="palette-list" role="listbox" aria-label="Results">
				{#each groups as group (group.id)}
					<div class="palette-group" role="group" aria-labelledby={group.id}>
						<div class="palette-group-label" id={group.id}>{group.title}</div>
						{#each group.entries as entry (entry.key)}
							<div
								id={optionId(entry.index)}
								class="palette-option"
								role="option"
								tabindex="-1"
								aria-selected={entry.index === activeIndex ? 'true' : 'false'}
								onmousedown={(event) => event.preventDefault()}
								onmouseenter={() => setActive(entry.index)}
								onclick={() => void runEntry(entry)}
								onkeydown={(event) => {
									if (event.key === 'Enter' || event.key === ' ') {
										event.preventDefault();
										void runEntry(entry);
									}
								}}
							>
								<Icon name={entry.icon} size={16} />
								<span class="palette-text">
									<span class={entry.labelMono ? 'palette-label mono-label' : 'palette-label'}>
										{entry.label}
									</span>
									{#if entry.sub}
										<span class={entry.subMono ? 'palette-sub mono-sub' : 'palette-sub'}>
											{entry.sub}
										</span>
									{/if}
								</span>
								{#if entry.hint}
									<span class="palette-hint">{entry.hint}</span>
								{/if}
							</div>
						{/each}
					</div>
				{/each}
				{#if eventsLoading}
					<p class="palette-note" role="status">Searching events…</p>
				{/if}
			</div>
		{:else if query.trim().length > 0}
			<p class="palette-empty" role="status">
				No matches for “{query.trim()}”. Try a page, action, endpoint, destination, or event text.
			</p>
		{:else}
			<p class="palette-empty">Start typing, or pick a page or action.</p>
		{/if}
	</div>

	{#snippet footer()}
		<span class="small muted palette-foot-hint">
			<kbd>↑</kbd> <kbd>↓</kbd> navigate <kbd>Enter</kbd> open <kbd>Esc</kbd> close
		</span>
		<Button variant="secondary" size="sm" onclick={closePalette}>Close</Button>
	{/snippet}
</Dialog>

<style>
	.palette {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-height: 240px;
	}

	.palette-search {
		position: relative;
	}

	.palette-search :global(svg) {
		position: absolute;
		inset-inline-start: var(--space-3);
		top: 50%;
		transform: translateY(-50%);
		color: var(--color-ink-soft);
		pointer-events: none;
	}

	.palette-input {
		padding-inline-start: 36px;
		font-size: var(--text-base);
		height: 44px;
	}

	.palette-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		max-height: min(48dvh, 420px);
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: none;
		-ms-overflow-style: none;
		margin-inline: calc(-1 * var(--space-2));
		padding-inline: var(--space-2);
	}

	.palette-list::-webkit-scrollbar {
		display: none;
	}

	.palette-group {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.palette-group-label {
		padding: var(--space-2) var(--space-2) var(--space-1);
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--color-ink-soft);
	}

	.palette-option {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 40px;
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-control);
		color: var(--color-ink);
		cursor: pointer;
	}

	.palette-option[aria-selected='true'] {
		background: var(--color-accent-soft);
		color: var(--color-accent-soft-ink);
	}

	.palette-option > :global(svg) {
		flex: 0 0 auto;
		color: var(--color-ink-soft);
	}

	.palette-option[aria-selected='true'] > :global(svg) {
		color: var(--color-accent-soft-ink);
	}

	.palette-text {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.palette-label {
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		line-height: var(--leading-sm);
		overflow-wrap: anywhere;
	}

	.palette-label.mono-label {
		font-family: var(--font-mono);
		font-size: var(--text-mono-sm);
		line-height: var(--leading-mono-sm);
	}

	.palette-sub {
		font-size: var(--text-xs);
		line-height: var(--leading-xs);
		color: var(--color-ink-soft);
		overflow-wrap: anywhere;
	}

	.palette-sub.mono-sub {
		font-family: var(--font-mono);
	}

	.palette-option[aria-selected='true'] .palette-sub {
		color: var(--color-accent-soft-ink);
	}

	.palette-hint {
		flex: 0 0 auto;
		font-family: var(--font-mono);
		font-size: var(--text-mono-xs);
		color: var(--color-ink-soft);
		white-space: nowrap;
	}

	.palette-option[aria-selected='true'] .palette-hint {
		color: var(--color-accent-soft-ink);
	}

	.palette-note {
		padding: var(--space-2) var(--space-2) var(--space-1);
		font-size: var(--text-xs);
		color: var(--color-ink-soft);
	}

	.palette-empty {
		padding: var(--space-6) var(--space-3);
		text-align: center;
		font-size: var(--text-sm);
		color: var(--color-ink-soft);
	}

	.palette-foot-hint {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		flex-wrap: wrap;
		margin-inline-end: auto;
	}

	@media (max-width: 479px) {
		.palette-foot-hint {
			display: none;
		}
	}

	@media (pointer: coarse) {
		.palette-option {
			min-height: var(--target-coarse);
		}
	}
</style>
