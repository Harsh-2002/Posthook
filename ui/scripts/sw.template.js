/* Posthook service worker (Tier 1 shell only). Generated at build time by scripts/build-sw.mjs.
   Never caches /api/*, /in/*, auth routes, or HTML navigations. */
const VERSION = '__POSTHOOK_VERSION__';
const CACHE = 'posthook-shell-' + VERSION;
const ASSETS = __POSTHOOK_ASSETS__;

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(ASSETS))
			.catch(() => undefined)
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith('posthook-shell-') && key !== CACHE)
						.map((key) => caches.delete(key))
				)
			)
			.then(() => self.clients.claim())
	);
});

self.addEventListener('message', (event) => {
	if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function isBypassed(url) {
	return (
		url.pathname.startsWith('/api/') ||
		url.pathname.startsWith('/in/') ||
		url.pathname.startsWith('/auth/') ||
		url.pathname === '/login' ||
		url.pathname === '/setup' ||
		url.pathname === '/sw.js'
	);
}

self.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET' || request.headers.has('range')) return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	if (isBypassed(url)) return;

	// Navigations: network only; fall back to the static offline page. Never cache HTML.
	if (request.mode === 'navigate') {
		event.respondWith(
			fetch(request).catch(() =>
				caches.match('/offline.html').then((cached) => cached || Response.error())
			)
		);
		return;
	}

	// Hashed immutable build assets: cache-first.
	if (url.pathname.startsWith('/_app/immutable/')) {
		event.respondWith(
			caches.match(request).then(
				(cached) =>
					cached ||
					fetch(request).then((response) => {
						if (response.ok) {
							const copy = response.clone();
							caches.open(CACHE).then((cache) => cache.put(request, copy));
						}
						return response;
					})
			)
		);
		return;
	}

	// Unhashed public shell files: network-first with cache fallback.
	if (ASSETS.includes(url.pathname)) {
		event.respondWith(
			fetch(request)
				.then((response) => {
					if (response.ok) {
						const copy = response.clone();
						caches.open(CACHE).then((cache) => cache.put(request, copy));
					}
					return response;
				})
				.catch(() => caches.match(request).then((cached) => cached || Response.error()))
		);
	}
});
