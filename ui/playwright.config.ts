import { defineConfig, devices } from '@playwright/test';

const viewport = { width: 1280, height: 800 };

export default defineConfig({
	testDir: './e2e',
	outputDir: './test-results',
	timeout: 45_000,
	expect: { timeout: 8_000 },
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 1 : 0,
	workers: process.env.CI ? 2 : undefined,
	reporter: [['list'], ['html', { open: 'never' }]],
	use: {
		viewport,
		locale: 'en-US',
		timezoneId: 'UTC',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
		actionTimeout: 10_000,
		navigationTimeout: 15_000
	},
	projects: [
		{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport } },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'], viewport } },
		{ name: 'webkit', use: { ...devices['Desktop Safari'], viewport } }
	]
});
