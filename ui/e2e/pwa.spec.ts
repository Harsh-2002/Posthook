import { expect, test } from './fixtures';

test.describe('PWA assets and offline shell', () => {
	test('manifest, icons, service worker, offline page, and security headers are served', async ({
		page,
		app
	}) => {
		const manifestRes = await fetch(`${app.baseURL}/manifest.webmanifest`);
		expect(manifestRes.status).toBe(200);
		expect(manifestRes.headers.get('content-type')).toContain('application/manifest+json');
		const manifest = (await manifestRes.json()) as {
			name: string;
			short_name: string;
			start_url: string;
			scope: string;
			display: string;
			theme_color: string;
			background_color: string;
			icons: { src: string; sizes: string; type: string; purpose?: string }[];
			shortcuts: { name: string; url: string }[];
		};
		expect(manifest).toMatchObject({
			name: 'PostHook',
			short_name: 'PostHook',
			start_url: '/',
			scope: '/',
			display: 'standalone'
		});
		expect(manifest.theme_color).toMatch(/^#[0-9A-Fa-f]{6}$/);
		expect(manifest.background_color).toMatch(/^#[0-9A-Fa-f]{6}$/);
		expect(manifest.icons).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					src: '/icons/icon-192.png',
					sizes: '192x192',
					type: 'image/png'
				}),
				expect.objectContaining({
					src: '/icons/icon-512.png',
					sizes: '512x512',
					type: 'image/png'
				}),
				expect.objectContaining({
					src: '/icons/icon-maskable-512.png',
					sizes: '512x512',
					purpose: 'maskable'
				})
			])
		);
		expect(manifest.shortcuts).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ name: 'Endpoints', url: '/endpoints' }),
				expect.objectContaining({ name: 'Deliveries', url: '/deliveries' })
			])
		);

		for (const icon of manifest.icons) {
			const res = await fetch(`${app.baseURL}${icon.src}`);
			expect(res.status, icon.src).toBe(200);
			expect(res.headers.get('content-type')).toContain('image/png');
			const bytes = new Uint8Array(await res.arrayBuffer());
			expect(bytes.length, icon.src).toBeGreaterThan(100);
			expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
		}

		const swRes = await fetch(`${app.baseURL}/sw.js`);
		expect(swRes.status).toBe(200);
		expect(swRes.headers.get('content-type')).toMatch(/javascript/);
		expect(swRes.headers.get('cache-control')).toBe('no-cache');
		const swText = await swRes.text();
		expect(swText).toContain('posthook-shell-');
		expect(swText).toContain('/offline.html');
		expect(swText).toContain('/_app/immutable/');
		expect(swText).not.toMatch(/\n\t"\/assets\//);
		expect(swText).not.toContain('__POSTHOOK_');
		expect(swText).toContain("url.pathname.startsWith('/api/')");

		const offlineRes = await fetch(`${app.baseURL}/offline.html`);
		expect(offlineRes.status).toBe(200);
		expect(offlineRes.headers.get('content-type')).toContain('text/html');
		const offlineHtml = await offlineRes.text();
		expect(offlineHtml).toContain('PostHook is offline');
		expect(offlineHtml).toContain('/offline.css');
		const offlineCss = await fetch(`${app.baseURL}/offline.css`);
		expect(offlineCss.status).toBe(200);
		expect(offlineCss.headers.get('content-type')).toContain('text/css');

		const homeRes = await fetch(`${app.baseURL}/`, { headers: { accept: 'text/html' } });
		expect(homeRes.status).toBe(200);
		const csp = homeRes.headers.get('content-security-policy') ?? '';
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain("script-src 'self' 'sha256-");
		expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
		expect(csp).toContain("object-src 'none'");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(csp).toContain("worker-src 'self'");
		expect(csp).toContain("base-uri 'none'");
		expect(csp).toContain("form-action 'self'");
		expect(homeRes.headers.get('x-content-type-options')).toBe('nosniff');
		expect(homeRes.headers.get('x-frame-options')).toBe('DENY');
		expect(homeRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
		expect(homeRes.headers.get('permissions-policy')).toContain('camera=()');
		expect(homeRes.headers.get('permissions-policy')).toContain('microphone=()');
		expect(homeRes.headers.get('permissions-policy')).toContain('geolocation=()');
		expect(homeRes.headers.get('cross-origin-opener-policy')).toBe('same-origin');
		expect(homeRes.headers.get('cross-origin-resource-policy')).toBe('same-origin');
		const homeHtml = await homeRes.text();
		expect(homeHtml).toContain('rel="manifest" href="/manifest.webmanifest"');
		expect(homeHtml).toContain('http-equiv="content-security-policy"');

		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Receive your first event.' })).toBeVisible();
		await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
			'href',
			'/manifest.webmanifest'
		);
	});

	test('service worker registers and offline navigations fall back to offline.html', async ({
		page,
		context,
		browserName,
		app
	}) => {
		test.skip(
			browserName !== 'chromium',
			'Offline service-worker fallback is verified in Chromium only'
		);
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Receive your first event.' })).toBeVisible();
		await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
		const swState = await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.ready;
			return registration.active?.state ?? null;
		});
		expect(swState).toBe('activated');
		await expect
			.poll(async () =>
				page.evaluate(async () => {
					const keys = await caches.keys();
					const cacheName = keys.find((key) => key.startsWith('posthook-shell-'));
					if (!cacheName) return false;
					const cache = await caches.open(cacheName);
					return Boolean(await cache.match('/offline.html'));
				})
			)
			.toBe(true);
		for (const pathname of ['/api/v1/session', '/login', '/setup']) {
			const cached = await page.evaluate(async (value) => {
				const keys = await caches.keys();
				for (const key of keys) {
					const cache = await caches.open(key);
					if (await cache.match(value)) return true;
				}
				return false;
			}, pathname);
			expect(cached, `${pathname} must not be cached`).toBe(false);
		}

		await context.setOffline(true);
		try {
			await page.goto(`${app.baseURL}/offline-check`, { waitUntil: 'domcontentloaded' });
			await expect(page.getByRole('heading', { name: 'PostHook is offline' })).toBeVisible();
			await expect(page.getByRole('link', { name: 'Try again' })).toBeVisible();
			const apiResult = await page.evaluate(async () => {
				try {
					const res = await fetch('/api/v1/session');
					return `status:${res.status}`;
				} catch {
					return 'network-error';
				}
			});
			expect(apiResult).toBe('network-error');
		} finally {
			await context.setOffline(false);
		}
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Receive your first event.' })).toBeVisible();
	});
});
