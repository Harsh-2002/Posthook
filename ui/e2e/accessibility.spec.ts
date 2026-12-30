import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { noHorizontalOverflow, seedRichData, type RichSeed } from './helpers';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

interface ScanFailure {
	label: string;
	violations: {
		id: string;
		impact: string | null | undefined;
		help: string;
		nodes: { target: unknown[]; failureSummary: string | undefined }[];
	}[];
}

async function scan(page: Page, label: string, failures: ScanFailure[]): Promise<void> {
	await page.evaluate(async () => {
		const finite = document
			.getAnimations()
			.filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
		await Promise.all(finite.map((animation) => animation.finished.catch(() => undefined)));
		await document.fonts.ready;
	});
	await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
	const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
	if (result.violations.length > 0) {
		failures.push({
			label,
			violations: result.violations.map((violation) => ({
				id: violation.id,
				impact: violation.impact,
				help: violation.help,
				nodes: violation.nodes.map((node) => ({
					target: node.target,
					failureSummary: node.failureSummary
				}))
			}))
		});
	}
}

async function setTheme(page: Page, baseURL: string, theme: 'light' | 'dark'): Promise<void> {
	await page.goto(`${baseURL}/`);
	await page.evaluate((value: string) => localStorage.setItem('posthook:theme', value), theme);
}

async function visit(page: Page, route: string, theme: 'light' | 'dark'): Promise<void> {
	await page.goto(route);
	await expect(page.locator('main h1').first()).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

function desktopRoutes(seed: RichSeed): string[] {
	return [
		'/',
		'/endpoints',
		`/endpoints/${seed.endpointId}`,
		`/endpoints/${seed.endpointId}?tab=routes`,
		`/events/${seed.eventIds[0]}`,
		'/deliveries',
		'/dead-letters',
		'/destinations',
		'/api-keys',
		'/audit',
		'/settings'
	];
}

test.describe('axe accessibility — public desktop', () => {
	test('key routes in light and dark themes have no WCAG A/AA violations', async ({
		page,
		app,
		receiver
	}) => {
		test.setTimeout(150_000);
		const seed = await seedRichData(app.baseURL, receiver, 'axe-desktop');
		const failures: ScanFailure[] = [];
		for (const theme of ['light', 'dark'] as const) {
			await setTheme(page, app.baseURL, theme);
			for (const route of desktopRoutes(seed)) {
				await visit(page, route, theme);
				await scan(page, `desktop ${theme} ${route}`, failures);
			}
			await visit(page, '/endpoints', theme);
			await page.getByRole('button', { name: 'New endpoint' }).click();
			const dialog = page.getByRole('dialog', { name: 'New endpoint' });
			await expect(dialog).toBeVisible();
			await expect
				.poll(async () => {
					const box = await dialog.boundingBox();
					return box ? Math.round(box.height) : 0;
				})
				.toBeGreaterThan(100);
			await scan(page, `desktop ${theme} New endpoint dialog`, failures);
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();

			await visit(page, '/', theme);
			await page.keyboard.press('ControlOrMeta+k');
			const palette = page.getByRole('dialog', { name: 'Jump to' });
			await expect(palette).toBeVisible();
			await expect(palette.getByRole('combobox')).toBeFocused();
			await scan(page, `desktop ${theme} command palette`, failures);
			await page.keyboard.press('Escape');
			await expect(palette).toBeHidden();
		}
		expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
	});
});

test.describe('axe accessibility — public mobile', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

	test('key mobile routes and the More sheet in light and dark have no WCAG A/AA violations', async ({
		page,
		app,
		receiver
	}) => {
		test.setTimeout(150_000);
		const seed = await seedRichData(app.baseURL, receiver, 'axe-mobile');
		const failures: ScanFailure[] = [];
		for (const theme of ['light', 'dark'] as const) {
			await setTheme(page, app.baseURL, theme);
			await visit(page, '/', theme);
			await noHorizontalOverflow(page, `mobile ${theme} /`);
			await page
				.getByRole('navigation', { name: 'Primary mobile' })
				.getByRole('button', { name: 'More' })
				.click();
			const more = page.getByRole('dialog', { name: 'More' });
			await expect(more).toBeVisible();
			await expect
				.poll(async () => {
					const box = await more.boundingBox();
					return box ? Math.abs(box.y + box.height - 844) : Number.POSITIVE_INFINITY;
				})
				.toBeLessThanOrEqual(1.5);
			await scan(page, `mobile ${theme} More sheet`, failures);
			await page.keyboard.press('Escape');
			await expect(more).toBeHidden();

			await page.getByRole('button', { name: /Search and commands/ }).click();
			const palette = page.getByRole('dialog', { name: 'Jump to' });
			await expect(palette).toBeVisible();
			await expect(palette.getByRole('combobox')).toBeFocused();
			await scan(page, `mobile ${theme} command palette`, failures);
			await page.keyboard.press('Escape');
			await expect(palette).toBeHidden();

			await visit(page, `/endpoints/${seed.endpointId}`, theme);
			await page.getByRole('button', { name: /^Filters/ }).click();
			const filterSheet = page.getByRole('dialog', { name: 'Filter events' });
			await expect(filterSheet).toBeVisible();
			await scan(page, `mobile ${theme} event filter sheet`, failures);
			await page.keyboard.press('Escape');
			await expect(filterSheet).toBeHidden();

			const routes = [
				'/',
				`/endpoints/${seed.endpointId}`,
				'/deliveries',
				'/settings',
				'/destinations/new'
			];
			for (const route of routes) {
				await visit(page, route, theme);
				await scan(page, `mobile ${theme} ${route}`, failures);
			}
		}
		expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
	});
});

test.describe('axe accessibility — tablet rail 768', () => {
	test.use({ viewport: { width: 768, height: 1024 } });

	test('tablet rail routes and command palette have no WCAG A/AA violations', async ({
		page,
		app,
		receiver
	}) => {
		test.setTimeout(120_000);
		const seed = await seedRichData(app.baseURL, receiver, 'axe-tablet');
		const failures: ScanFailure[] = [];
		for (const theme of ['light', 'dark'] as const) {
			await setTheme(page, app.baseURL, theme);
			for (const route of ['/', `/endpoints/${seed.endpointId}`, '/deliveries', '/settings']) {
				await visit(page, route, theme);
				await scan(page, `tablet ${theme} ${route}`, failures);
			}
			await visit(page, '/', theme);
			await page.getByRole('button', { name: /Search and commands/ }).click();
			const palette = page.getByRole('dialog', { name: 'Jump to' });
			await expect(palette).toBeVisible();
			await scan(page, `tablet ${theme} command palette`, failures);
			await page.keyboard.press('Escape');
			await expect(palette).toBeHidden();
		}
		expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
	});
});

test.describe('axe accessibility — private auth pages', () => {
	test.use({ access: 'private' });

	test('setup and login pages have no WCAG A/AA violations', async ({ page }) => {
		const failures: ScanFailure[] = [];
		await page.goto('/');
		await expect(page).toHaveURL(/\/setup$/);
		await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
		await scan(page, 'private setup', failures);

		await page.locator('#setup-username').fill('owner');
		await page.locator('#setup-password').fill('accessible-passphrase-123');
		await page.locator('#setup-confirm').fill('accessible-passphrase-123');
		await page.getByRole('button', { name: 'Create account' }).click();
		await expect(page.getByRole('heading', { name: 'Receive your first event.' })).toBeVisible();

		await page.getByRole('button', { name: /^Account and appearance/ }).click();
		const popover = page.getByRole('dialog', { name: 'Account and appearance' });
		await expect(popover).toBeVisible();
		await popover.getByRole('button', { name: 'Sign out' }).click();
		await expect(page).toHaveURL(/\/login$/);
		await expect(
			page.getByRole('heading', { name: 'Sign in to your PostHook instance.' })
		).toBeVisible();
		await scan(page, 'private login', failures);

		await page.goto('/login?expired=1');
		await expect(page.getByText('Your session ended. Sign in again to continue.')).toBeVisible();
		await scan(page, 'private login expired notice', failures);
		expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
	});
});
