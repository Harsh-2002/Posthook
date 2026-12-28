import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

const apiOrigin = process.env.POSTHOOK_DEV_API ?? 'http://127.0.0.1:8787';

export default defineConfig({
	plugins: [
		sveltekit({
			// Build-time CSP meta for the fallback page. frame-ancestors is added by Blood's HTTP header
			// (meta CSP cannot carry frame-ancestors). style-src-attr is required because the SvelteKit 3
			// runtime injects the route announcer with an inline style attribute.
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self'],
					'style-src-attr': ['unsafe-inline'],
					'img-src': ['self', 'data:'],
					'font-src': ['self'],
					'connect-src': ['self'],
					'worker-src': ['self'],
					'manifest-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['none'],
					'form-action': ['self']
				}
			},
			compilerOptions: {
				// Force runes mode for app code, except for libraries.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({
				pages: 'build',
				assets: 'build',
				fallback: '200.html',
				precompress: false,
				strict: true
			})
		})
	],
	server: {
		// Same-origin dev: the browser calls /api on :5173 and Vite forwards to Blood.
		proxy: {
			'/api': {
				target: apiOrigin,
				changeOrigin: false,
				ws: false,
				timeout: 0,
				proxyTimeout: 0
			},
			'/in': {
				target: apiOrigin,
				changeOrigin: false
			}
		}
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
