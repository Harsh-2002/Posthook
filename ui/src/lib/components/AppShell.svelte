<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, type Snippet } from 'svelte';
	import { api, errorMessage } from '../api/client.ts';
	import { session } from '../stores/session.svelte.ts';
	import { watchStream } from '../stores/stream.svelte.ts';
	import { pwa } from '../stores/pwa.svelte.ts';
	import { toasts } from '../stores/toasts.svelte.ts';
	import Brand from './Brand.svelte';
	import Button from './Button.svelte';
	import CommandPalette from './CommandPalette.svelte';
	import Dialog from './Dialog.svelte';
	import Icon from './Icon.svelte';
	import ShortcutsDialog from './ShortcutsDialog.svelte';
	import ThemeControl from './ThemeControl.svelte';

	interface Props {
		children: Snippet;
	}
	let { children }: Props = $props();

	interface NavItem {
		href: string;
		label: string;
		icon: string;
	}

	const primary: NavItem[] = [
		{ href: '/', label: 'Overview', icon: 'overview' },
		{ href: '/endpoints', label: 'Endpoints', icon: 'endpoints' },
		{ href: '/deliveries', label: 'Deliveries', icon: 'deliveries' },
		{ href: '/dead-letters', label: 'Dead letters', icon: 'dead-letters' }
	];
	const configure: NavItem[] = [
		{ href: '/destinations', label: 'Destinations', icon: 'destinations' },
		{ href: '/api-keys', label: 'API keys', icon: 'api-keys' },
		{ href: '/audit', label: 'Audit log', icon: 'clock' }
	];

	let pathname = $derived(page.url.pathname);
	let moreOpen = $state(false);
	let shortcutsOpen = $state(false);
	let paletteOpen = $state(false);
	let modKey = $state('Ctrl');
	let accountOpen = $state(false);
	let accountWrap: HTMLDivElement | undefined;
	let online = $state(true);
	let logoutBusy = $state(false);
	let queueCount = $state(0);
	let deadCount = $state(0);
	let lastPath = '';
	let liveMessage = $state('');
	let publicMode = $derived(session.state === 'public');

	function isActive(href: string): boolean {
		if (href === '/') return pathname === '/';
		if (href === '/endpoints') {
			return pathname.startsWith('/endpoints') || pathname.startsWith('/events');
		}
		return pathname === href || pathname.startsWith(href + '/');
	}

	let moreActive = $derived(
		['/dead-letters', '/destinations', '/api-keys', '/audit', '/settings'].some((p) =>
			pathname.startsWith(p)
		)
	);

	let deadLinkCount = $derived(deadCount);
	let deliveryLinkCount = $derived(queueCount);

	$effect(() => {
		const path = pathname;
		if (path === lastPath) return;
		const isFirst = lastPath === '';
		lastPath = path;
		accountOpen = false;
		moreOpen = false;
		if (isFirst) return;
		requestAnimationFrame(() => {
			const main = document.getElementById('main');
			main?.focus({ preventScroll: true });
			window.scrollTo({ top: 0 });
		});
	});

	$effect(() => {
		let cancelled = false;
		async function loadCounts() {
			try {
				const o = await api.overview.get();
				if (cancelled) return;
				queueCount = o.signals.queued + o.signals.retrying;
				deadCount = o.signals.dead_total;
			} catch {
				// counts are supplementary; the pages show their own errors
			}
		}
		void loadCounts();
		const stop = watchStream(
			['event.received', 'delivery.updated', 'config.updated'],
			() => {
				if (document.visibilityState === 'visible') void loadCounts();
			},
			180
		);
		return () => {
			cancelled = true;
			stop();
		};
	});

	$effect(() => {
		if (!accountOpen || !accountWrap) return;
		function onPointerDown(event: PointerEvent) {
			if (!accountWrap?.contains(event.target as Node)) accountOpen = false;
		}
		function onKeydown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				accountOpen = false;
				const trigger = accountWrap?.querySelector<HTMLButtonElement>('.account-btn');
				trigger?.focus();
			}
		}
		window.addEventListener('pointerdown', onPointerDown);
		window.addEventListener('keydown', onKeydown);
		return () => {
			window.removeEventListener('pointerdown', onPointerDown);
			window.removeEventListener('keydown', onKeydown);
		};
	});

	onMount(() => {
		online = navigator.onLine !== false;
		if (/Mac|iPhone|iPad/.test(navigator.platform)) modKey = '⌘';
		const onOnline = () => {
			online = true;
			liveMessage = 'Back online. Updates resumed.';
		};
		const onOffline = () => {
			online = false;
		};
		const onKeydown = (event: KeyboardEvent) => {
			if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
			if (event.key.toLowerCase() !== 'k') return;
			event.preventDefault();
			if (paletteOpen) {
				paletteOpen = false;
				return;
			}
			if (document.querySelector('dialog[open]')) return;
			paletteOpen = true;
		};
		window.addEventListener('online', onOnline);
		window.addEventListener('offline', onOffline);
		window.addEventListener('keydown', onKeydown);
		return () => {
			window.removeEventListener('online', onOnline);
			window.removeEventListener('offline', onOffline);
			window.removeEventListener('keydown', onKeydown);
		};
	});

	async function signOut() {
		if (logoutBusy) return;
		logoutBusy = true;
		accountOpen = false;
		moreOpen = false;
		try {
			await session.logout();
		} catch (err) {
			session.markSignedOut();
			toasts.push(errorMessage(err));
		} finally {
			logoutBusy = false;
			await goto('/login');
		}
	}

	function retryConnection() {
		online = navigator.onLine !== false;
		liveMessage = '';
		window.dispatchEvent(new Event('online'));
	}

	function openShortcuts() {
		shortcutsOpen = true;
	}

	function reloadForUpdate() {
		pwa.reloadForUpdate();
	}
</script>

<a
	class="skip-link"
	href="#main"
	onclick={(event) => {
		event.preventDefault();
		document.getElementById('main')?.focus();
	}}
>
	Skip to content
</a>

<div class="shell">
	<aside class="sidebar" aria-label="Sidebar">
		<div class="side-brand">
			<Brand href="/" wordmark size={24} />
		</div>

		<button
			type="button"
			class="palette-trigger"
			aria-haspopup="dialog"
			aria-expanded={paletteOpen}
			aria-keyshortcuts="Control+K Meta+K"
			onclick={() => (paletteOpen = true)}
		>
			<Icon name="search" size={16} />
			<span class="palette-trigger-label">Jump to…</span>
			<kbd class="palette-trigger-kbd">{modKey === '⌘' ? '⌘K' : 'Ctrl K'}</kbd>
			<span class="sr-only">Search and commands</span>
		</button>

		<nav class="side-nav scroll-hidden" aria-label="Primary">
			<ul class="nav-list">
				{#each primary as item (item.href)}
					<li>
						<a
							class="nav-item"
							href={item.href}
							aria-current={isActive(item.href) ? 'page' : undefined}
						>
							<Icon name={item.icon} size={20} />
							<span class="nav-label">{item.label}</span>
							{#if item.href === '/deliveries' && deliveryLinkCount > 0}
								<span class="nav-count" aria-label="{deliveryLinkCount} in queue">
									{deliveryLinkCount > 999 ? '999+' : deliveryLinkCount}
								</span>
							{:else if item.href === '/dead-letters' && deadLinkCount > 0}
								<span class="nav-count danger" aria-label="{deadLinkCount} dead letters">
									{deadLinkCount > 999 ? '999+' : deadLinkCount}
								</span>
							{/if}
						</a>
					</li>
				{/each}
			</ul>
			<p class="eyebrow side-label">Configure</p>
			<ul class="nav-list">
				{#each configure as item (item.href)}
					<li>
						<a
							class="nav-item"
							href={item.href}
							aria-current={isActive(item.href) ? 'page' : undefined}
						>
							<Icon name={item.icon} size={20} />
							<span class="nav-label">{item.label}</span>
						</a>
					</li>
				{/each}
			</ul>
		</nav>

		<div class="side-foot">
			{#if pwa.updateReady}
				<div class="update-notice">
					<p class="xs">A new version is ready.</p>
					<Button variant="secondary" size="sm" onclick={reloadForUpdate}>Reload</Button>
				</div>
			{/if}

			<a
				class="nav-item side-settings"
				href="/settings"
				aria-current={isActive('/settings') ? 'page' : undefined}
			>
				<Icon name="settings" size={20} />
				<span class="nav-label">Settings</span>
			</a>

			<div class="account-wrap" bind:this={accountWrap}>
				<button
					type="button"
					class="account-btn"
					aria-haspopup="dialog"
					aria-expanded={accountOpen}
					aria-label={publicMode
						? 'Appearance and shortcuts'
						: 'Account and appearance: ' + (session.user?.username ?? 'account')}
					onclick={() => (accountOpen = !accountOpen)}
				>
					<span class="avatar" aria-hidden="true">
						{#if publicMode}
							<Icon name="monitor" size={15} />
						{:else}
							{(session.user?.username ?? '?').slice(0, 1).toUpperCase()}
						{/if}
					</span>
					<span class="account-name">
						{publicMode ? 'Appearance' : (session.user?.username ?? 'Account')}
					</span>
					<Icon name={accountOpen ? 'chevron-down' : 'chevron-up'} size={14} />
				</button>
				{#if accountOpen}
					<div
						class="account-pop"
						role="dialog"
						aria-label={publicMode ? 'Appearance and shortcuts' : 'Account and appearance'}
					>
						{#if !publicMode}
							<p class="strong break">{session.user?.username ?? 'Account'}</p>
						{/if}
						<div class="field">
							<span class="field-label">Appearance</span>
							<ThemeControl name="account-theme" layout="seg" />
						</div>
						<hr class="rule" />
						<button
							type="button"
							class="pop-item"
							onclick={() => {
								accountOpen = false;
								openShortcuts();
							}}
						>
							<Icon name="command" size={16} /> Keyboard shortcuts
						</button>
						{#if !publicMode}
							<button type="button" class="pop-item" onclick={signOut} disabled={logoutBusy}>
								<Icon name="logout" size={16} />
								{logoutBusy ? 'Signing out…' : 'Sign out'}
							</button>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</aside>

	<header class="topbar">
		<Brand href="/" size={22} wordmark />
		<button
			type="button"
			class="btn btn-ghost btn-icon topbar-search"
			aria-label="Search and commands"
			aria-haspopup="dialog"
			aria-expanded={paletteOpen}
			aria-keyshortcuts="Control+K Meta+K"
			onclick={() => (paletteOpen = true)}
		>
			<Icon name="search" size={18} />
		</button>
	</header>

	<div class="main-col">
		{#if !online}
			<div class="banner banner-offline" role="status">
				<Icon name="wifi-off" size={16} />
				<span class="grow"> You're offline. Events won't update and changes can't be saved. </span>
				<button type="button" class="btn btn-secondary btn-sm" onclick={retryConnection}>
					Retry
				</button>
			</div>
		{/if}
		{#if pwa.updateReady}
			<div class="banner banner-update" role="status">
				<Icon name="refresh" size={16} />
				<span class="grow">A new version is ready.</span>
				<button type="button" class="btn btn-secondary btn-sm" onclick={reloadForUpdate}>
					Reload
				</button>
			</div>
		{/if}
		<main id="main" tabindex="-1">
			{@render children()}
		</main>
	</div>

	<nav class="tabbar" aria-label="Primary mobile">
		{#each [{ href: '/', label: 'Overview', icon: 'overview' }, { href: '/endpoints', label: 'Endpoints', icon: 'endpoints' }, { href: '/deliveries', label: 'Deliveries', icon: 'deliveries' }] as item (item.href)}
			<a class="tab-item" href={item.href} aria-current={isActive(item.href) ? 'page' : undefined}>
				<span class="tab-pill"><Icon name={item.icon} size={20} /></span>
				<span class="tab-label">{item.label}</span>
			</a>
		{/each}
		<button
			type="button"
			class="tab-item"
			aria-current={moreActive ? 'page' : undefined}
			aria-haspopup="dialog"
			aria-expanded={moreOpen}
			onclick={() => (moreOpen = true)}
		>
			<span class="tab-pill"><Icon name="menu" size={20} /></span>
			<span class="tab-label">More</span>
		</button>
	</nav>
</div>

<Dialog bind:open={moreOpen} title="More" size="sm" onclose={() => (moreOpen = false)}>
	<nav aria-label="More pages" class="more-list">
		<a
			class="more-row"
			href="/dead-letters"
			aria-current={isActive('/dead-letters') ? 'page' : undefined}
			onclick={() => (moreOpen = false)}
		>
			<Icon name="dead-letters" size={18} /> Dead letters
			{#if deadLinkCount > 0}<span class="nav-count danger">{deadLinkCount}</span>{/if}
		</a>
		<a
			class="more-row"
			href="/destinations"
			aria-current={isActive('/destinations') ? 'page' : undefined}
			onclick={() => (moreOpen = false)}
		>
			<Icon name="destinations" size={18} /> Destinations
		</a>
		<a
			class="more-row"
			href="/api-keys"
			aria-current={isActive('/api-keys') ? 'page' : undefined}
			onclick={() => (moreOpen = false)}
		>
			<Icon name="api-keys" size={18} /> API keys
		</a>
		<a
			class="more-row"
			href="/audit"
			aria-current={isActive('/audit') ? 'page' : undefined}
			onclick={() => (moreOpen = false)}
		>
			<Icon name="clock" size={18} /> Audit log
		</a>
		<a
			class="more-row"
			href="/settings"
			aria-current={isActive('/settings') ? 'page' : undefined}
			onclick={() => (moreOpen = false)}
		>
			<Icon name="settings" size={18} /> Settings
		</a>
		<button
			type="button"
			class="more-row"
			onclick={() => {
				moreOpen = false;
				openShortcuts();
			}}
		>
			<Icon name="command" size={18} /> Keyboard shortcuts
		</button>
		{#if pwa.updateReady}
			<button type="button" class="more-row" onclick={reloadForUpdate}>
				<Icon name="refresh" size={18} /> Reload for update
			</button>
		{/if}
	</nav>
	<div class="field">
		<span class="field-label">Appearance</span>
		<ThemeControl name="more-theme" layout="stack" />
	</div>
	{#if !publicMode}
		<button type="button" class="more-row" onclick={signOut} disabled={logoutBusy}>
			<Icon name="logout" size={18} />
			{logoutBusy ? 'Signing out…' : 'Sign out'}
		</button>
	{/if}
</Dialog>

<ShortcutsDialog bind:open={shortcutsOpen} onclose={() => (shortcutsOpen = false)} />
<CommandPalette
	bind:open={paletteOpen}
	onclose={() => (paletteOpen = false)}
	onopenShortcuts={() => (shortcutsOpen = true)}
	onsignout={signOut}
/>

<div class="sr-only" role="status" aria-live="polite">{liveMessage}</div>

<style>
	.shell {
		min-height: 100dvh;
	}

	main:focus {
		outline: none;
	}

	/* Sidebar (expanded >=1024, rail 768-1023) */
	.sidebar {
		position: fixed;
		inset-block: 0;
		inset-inline-start: 0;
		width: var(--layout-sidebar);
		background: var(--color-surface);
		border-inline-end: 1px solid var(--color-hairline);
		display: flex;
		flex-direction: column;
		z-index: var(--z-nav);
	}

	.side-brand {
		display: flex;
		align-items: center;
		min-height: var(--layout-topbar);
		padding: 0 var(--space-4);
		flex: 0 0 auto;
	}

	.palette-trigger {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 36px;
		margin: 0 var(--space-3) var(--space-2);
		padding: 0 var(--space-3);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-control);
		background: var(--color-sunken);
		color: var(--color-ink-soft);
		font-size: var(--text-sm);
		text-align: left;
		flex: 0 0 auto;
	}

	.palette-trigger:hover {
		background: var(--color-hover);
		color: var(--color-ink);
	}

	.palette-trigger-label {
		flex: 1 1 auto;
	}

	.palette-trigger-kbd {
		flex: 0 0 auto;
		font-size: var(--text-xs);
		color: var(--color-ink-soft);
	}

	.topbar-search {
		flex: 0 0 auto;
	}

	@media (pointer: coarse) {
		.palette-trigger {
			min-height: var(--target-coarse);
		}
	}

	.side-nav {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		padding: var(--space-2) var(--space-3) var(--space-3);
	}

	.nav-list {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.nav-item {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 40px;
		padding: 0 var(--space-3);
		border-radius: var(--radius-control);
		color: var(--color-ink-soft);
		text-decoration: none;
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.nav-item:hover {
		background: var(--color-hover);
		color: var(--color-ink);
	}

	.nav-item[aria-current='page'] {
		background: var(--color-accent-soft);
		color: var(--color-accent-soft-ink);
		font-weight: var(--weight-medium);
	}

	.nav-item[aria-current='page']::before {
		content: '';
		position: absolute;
		inset-inline-start: 0;
		inset-block: var(--space-2);
		width: 2px;
		border-radius: var(--radius-pill);
		background: var(--color-accent);
	}

	.nav-label {
		flex: 1 1 auto;
		min-width: 0;
	}

	.nav-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 22px;
		height: 20px;
		padding: 0 5px;
		border-radius: var(--radius-pill);
		background: var(--color-sunken);
		color: var(--color-ink-soft);
		font-family: var(--font-mono);
		font-size: var(--text-mono-xs);
		font-weight: var(--weight-medium);
	}

	.nav-count.danger {
		background: var(--color-danger-soft);
		color: var(--color-danger);
	}

	.side-label {
		padding: var(--space-4) var(--space-3) var(--space-1);
	}

	.side-foot {
		flex: 0 0 auto;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: var(--space-2) var(--space-3) calc(var(--space-3) + env(safe-area-inset-bottom));
		border-top: 1px solid var(--color-hairline);
	}

	.update-notice {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		flex-wrap: wrap;
		padding: var(--space-2) var(--space-3);
		margin-bottom: var(--space-1);
		background: var(--color-accent-soft);
		border-radius: var(--radius-control);
	}

	.account-wrap {
		position: relative;
	}

	.account-btn {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		min-height: 40px;
		padding: 0 var(--space-2);
		border: 0;
		border-radius: var(--radius-control);
		background: transparent;
		color: var(--color-ink);
		font-size: var(--text-sm);
		text-align: left;
	}

	.account-btn:hover {
		background: var(--color-hover);
	}

	.avatar {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 26px;
		border-radius: var(--radius-control);
		background: var(--color-sunken);
		border: 1px solid var(--color-hairline);
		font-family: var(--font-mono);
		font-size: var(--text-mono-xs);
		font-weight: var(--weight-medium);
		flex: 0 0 auto;
	}

	.account-name {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.account-pop {
		position: absolute;
		bottom: calc(100% + 6px);
		left: 0;
		width: 248px;
		max-width: calc(100vw - 24px);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-3);
		background: var(--color-raised);
		border: 1px solid var(--color-hairline-strong);
		border-radius: var(--radius-surface);
		box-shadow: var(--shadow-popover);
		z-index: var(--z-popover);
	}

	.pop-item {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 36px;
		padding: 0 var(--space-2);
		border: 0;
		border-radius: var(--radius-control);
		background: transparent;
		color: var(--color-ink);
		font-size: var(--text-sm);
		text-align: left;
	}

	.pop-item:hover {
		background: var(--color-hover);
	}

	.main-col {
		margin-inline-start: var(--layout-sidebar);
		min-width: 0;
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
	}

	.topbar,
	.tabbar {
		display: none;
	}

	.banner {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-3);
		min-height: 36px;
		padding: var(--space-2) var(--layout-inset);
		font-size: var(--text-sm);
		line-height: var(--leading-sm);
		border-bottom: 1px solid var(--color-hairline);
	}

	.banner-offline {
		background: var(--color-warning-soft);
		color: var(--color-ink);
	}

	.banner-offline :global(svg) {
		color: var(--color-warning);
		flex: 0 0 auto;
	}

	.banner-update {
		background: var(--color-accent-soft);
		color: var(--color-ink);
	}

	.more-list {
		display: flex;
		flex-direction: column;
	}

	.more-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 48px;
		padding: 0 var(--space-1);
		border: 0;
		border-bottom: 1px solid var(--color-hairline);
		background: transparent;
		color: var(--color-ink);
		font-size: var(--text-base);
		text-align: left;
		text-decoration: none;
	}

	.more-row:hover,
	.more-row[aria-current='page'] {
		color: var(--color-accent);
	}

	.more-row[aria-current='page'] {
		font-weight: var(--weight-medium);
	}

	/* Tablet rail: 768–1023 */
	@media (min-width: 768px) and (max-width: 1023px) {
		.sidebar {
			width: var(--layout-rail);
		}

		.side-brand {
			justify-content: center;
			padding: 0;
		}

		.side-brand :global(.brand) {
			gap: 0;
		}

		.side-brand :global(.wordmark) {
			display: none;
		}

		.side-label,
		.side-brand :global(.wordmark) {
			display: none;
		}

		.side-nav {
			padding: var(--space-2) var(--space-1) var(--space-2);
		}

		.palette-trigger {
			justify-content: center;
			margin: 0 var(--space-1) var(--space-2);
			padding: 0;
		}

		.palette-trigger-label,
		.palette-trigger-kbd {
			display: none;
		}

		.nav-item {
			flex-direction: column;
			justify-content: center;
			gap: var(--space-1);
			min-height: 60px;
			padding: 6px 4px;
			text-align: center;
		}

		.nav-label {
			flex: 0 0 auto;
			max-width: 100%;
			font-size: var(--text-xs);
			line-height: var(--leading-xs);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}

		.nav-count {
			position: absolute;
			top: 5px;
			inset-inline-end: 8px;
			min-width: 18px;
			height: 16px;
			font-size: 10px;
			padding: 0 4px;
		}

		.side-foot {
			padding: var(--space-2) var(--space-1) calc(var(--space-3) + env(safe-area-inset-bottom));
			align-items: stretch;
		}

		.update-notice {
			justify-content: center;
			padding: var(--space-2) var(--space-1);
		}

		.update-notice p {
			display: none;
		}

		.account-btn {
			justify-content: center;
			padding: 0;
		}

		.account-name,
		.account-btn :global(svg:last-child) {
			display: none;
		}

		.account-pop {
			left: calc(100% + 6px);
			bottom: 0;
		}

		.main-col {
			margin-inline-start: var(--layout-rail);
		}
	}

	/* Compact <768: top bar + bottom tabs */
	@media (max-width: 767px) {
		.sidebar {
			display: none;
		}

		.main-col {
			margin-inline-start: 0;
			padding-top: calc(var(--layout-topbar) + env(safe-area-inset-top));
			padding-bottom: calc(var(--layout-tabbar) + env(safe-area-inset-bottom));
		}

		.topbar {
			display: flex;
			align-items: center;
			justify-content: space-between;
			position: fixed;
			top: 0;
			left: 0;
			right: 0;
			z-index: var(--z-nav);
			min-height: calc(var(--layout-topbar) + env(safe-area-inset-top));
			padding: env(safe-area-inset-top) var(--space-3) 0 var(--space-4);
			background: var(--color-surface);
			border-bottom: 1px solid var(--color-hairline);
		}

		.tabbar {
			display: flex;
			align-items: stretch;
			position: fixed;
			bottom: 0;
			left: 0;
			right: 0;
			z-index: var(--z-nav);
			min-height: calc(var(--layout-tabbar) + env(safe-area-inset-bottom));
			padding-bottom: env(safe-area-inset-bottom);
			background: var(--color-surface);
			border-top: 1px solid var(--color-hairline);
		}

		.tab-item {
			flex: 1 1 0;
			display: flex;
			flex-direction: column;
			align-items: center;
			justify-content: center;
			gap: 2px;
			min-height: var(--layout-tabbar);
			min-width: 0;
			border: 0;
			background: transparent;
			color: var(--color-ink-soft);
			text-decoration: none;
			font-size: var(--text-xs);
			line-height: var(--leading-xs);
			font-weight: var(--weight-medium);
		}

		.tab-pill {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			width: 48px;
			height: 26px;
			border-radius: var(--radius-pill);
		}

		.tab-item[aria-current='page'] {
			color: var(--color-accent-soft-ink);
			font-weight: var(--weight-semibold);
		}

		.tab-item[aria-current='page'] .tab-pill {
			background: var(--color-accent-soft);
		}

		.nav-item {
			min-height: 44px;
		}
	}
</style>
