import { expect, test, type Page } from './fixtures';
import { noHorizontalOverflow, seedRichData, type RichSeed } from './helpers';

async function waitForSettled(page: Page): Promise<void> {
	await page.evaluate(async () => {
		await document.fonts.ready;
	});
	await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

async function waitForServiceWorker(page: Page): Promise<void> {
	await page.evaluate(async () => {
		if (!('serviceWorker' in navigator)) return;
		await navigator.serviceWorker.ready;
	});
	await expect
		.poll(async () =>
			page.evaluate(async () => {
				const keys = await caches.keys();
				const name = keys.find((key) => key.startsWith('posthook-shell-'));
				if (!name) return false;
				const cache = await caches.open(name);
				return (
					Boolean(await cache.match('/offline.html')) && Boolean(await cache.match('/favicon.svg'))
				);
			})
		)
		.toBe(true);
}

async function openMore(page: Page) {
	const mobileNav = page.getByRole('navigation', { name: 'Primary mobile' });
	await mobileNav.getByRole('button', { name: 'More' }).click();
	const dialog = page.getByRole('dialog', { name: 'More' });
	await expect(dialog).toBeVisible();
	return dialog;
}

function tourRoutes(seed: RichSeed): string[] {
	return [
		'/',
		'/endpoints',
		`/endpoints/${seed.endpointId}`,
		`/endpoints/${seed.endpointId}?tab=routes`,
		`/events/${seed.eventIds[0]}`,
		'/deliveries',
		`/deliveries/${seed.deliveries[0].id}`,
		'/dead-letters',
		'/destinations',
		'/destinations/new',
		'/api-keys',
		'/audit',
		'/settings',
		'/missing-page'
	];
}

test.describe('mobile 390x844', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

	test('More sheet navigation, bottom-sheet geometry, touch targets, and theme persistence', async ({
		page,
		app,
		receiver
	}) => {
		await seedRichData(app.baseURL, receiver, 'mobile');
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
		await waitForSettled(page);
		await expect(page.getByRole('navigation', { name: 'Primary mobile' })).toBeVisible();
		await expect(page.locator('aside.sidebar')).toBeHidden();
		await noHorizontalOverflow(page, 'mobile overview');

		const tabItems = page.getByRole('navigation', { name: 'Primary mobile' }).locator('.tab-item');
		await expect(tabItems).toHaveCount(4);
		for (const item of await tabItems.all()) {
			const box = await item.boundingBox();
			expect(box, 'tab item box').not.toBeNull();
			expect(box!.height).toBeGreaterThanOrEqual(44);
		}

		let more = await openMore(page);
		await expect
			.poll(async () => {
				const box = await more.boundingBox();
				return box ? Math.abs(box.y + box.height - 844) : Number.POSITIVE_INFINITY;
			})
			.toBeLessThanOrEqual(1.5);
		const sheet = await more.boundingBox();
		expect(sheet, 'More sheet box').not.toBeNull();
		expect(sheet!.x).toBeLessThanOrEqual(1);
		expect(sheet!.width).toBeGreaterThanOrEqual(388);
		expect(sheet!.y + sheet!.height).toBeGreaterThanOrEqual(842);
		expect(sheet!.y + sheet!.height).toBeLessThanOrEqual(845);
		const moreRows = more.locator('.more-row');
		expect(await moreRows.count()).toBeGreaterThanOrEqual(6);
		for (const row of await moreRows.all()) {
			const box = await row.boundingBox();
			expect(box, 'More row box').not.toBeNull();
			expect(box!.height).toBeGreaterThanOrEqual(44);
		}

		await more.getByRole('link', { name: 'Destinations' }).click();
		await expect(page).toHaveURL(/\/destinations$/);
		await expect(more).toBeHidden();
		await expect(page.getByRole('heading', { name: 'Destinations', level: 1 })).toBeVisible();
		await waitForSettled(page);
		await expect(page.locator('.mobile-cards')).toContainText('Receiver ok');
		await noHorizontalOverflow(page, 'mobile destinations');

		more = await openMore(page);
		await more.getByRole('link', { name: 'Settings' }).click();
		await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
		await expect(page.locator('#set-base-url')).toHaveValue(app.baseURL);
		await noHorizontalOverflow(page, 'mobile settings');

		more = await openMore(page);
		await more.locator('.check-row').filter({ hasText: 'Dark' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
		expect(await page.evaluate(() => localStorage.getItem('posthook:theme'))).toBe('dark');
		await page.keyboard.press('Escape');
		await expect(more).toBeHidden();
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
		await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

		more = await openMore(page);
		await more.getByRole('button', { name: 'Keyboard shortcuts' }).click();
		const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
		await expect(shortcuts).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(shortcuts).toBeHidden();

		more = await openMore(page);
		await more.locator('.check-row').filter({ hasText: 'Light' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
		await page.keyboard.press('Escape');
		await expect(more).toBeHidden();
	});

	test('forms open as bottom sheets and key routes never overflow horizontally', async ({
		page,
		app,
		receiver
	}) => {
		const seed = await seedRichData(app.baseURL, receiver, 'tour');
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(`console: ${message.text()}`);
		});

		await page.goto('/endpoints');
		await expect(page.getByRole('heading', { name: 'Endpoints', level: 1 })).toBeVisible();
		await waitForServiceWorker(page);
		await page.getByRole('button', { name: 'New endpoint' }).click();
		const createDialog = page.getByRole('dialog', { name: 'New endpoint' });
		await expect(createDialog).toBeVisible();
		await expect
			.poll(async () => {
				const box = await createDialog.boundingBox();
				return box ? Math.abs(box.y + box.height - 844) : Number.POSITIVE_INFINITY;
			})
			.toBeLessThanOrEqual(1.5);
		const dialogBox = await createDialog.boundingBox();
		expect(dialogBox, 'New endpoint sheet box').not.toBeNull();
		expect(dialogBox!.x).toBeLessThanOrEqual(1);
		expect(dialogBox!.width).toBeGreaterThanOrEqual(388);
		expect(dialogBox!.y + dialogBox!.height).toBeGreaterThanOrEqual(842);
		await expect(createDialog.locator('#new-ep-name')).toBeVisible();
		await createDialog.locator('#new-ep-name').fill('Mobile draft');
		await expect(createDialog.locator('#new-ep-name')).toHaveValue('Mobile draft');
		await page.keyboard.press('Escape');
		await expect(createDialog).toBeHidden();

		await page.goto('/destinations/new');
		await expect(page.getByRole('heading', { name: 'Add destination' })).toBeVisible();
		await page.getByLabel('Name', { exact: true }).fill('Mobile destination');
		await page.getByLabel('URL', { exact: true }).fill(receiver.url('/ok'));
		await page
			.getByRole('checkbox', { name: /Allow plain http:\/\/ for this destination/ })
			.check();
		await page.getByLabel('Address policy').selectOption('private');
		await noHorizontalOverflow(page, 'mobile destination form');

		for (const route of tourRoutes(seed)) {
			await page.goto(route);
			await expect(page.locator('main h1').first()).toBeVisible();
			await waitForSettled(page);
			await noHorizontalOverflow(page, `mobile ${route}`);
		}
		expect(errors).toEqual([]);
	});
});

test.describe('desktop 1280x800', () => {
	test('account popover switches themes, persists them, and Escape restores focus', async ({
		page
	}) => {
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Receive your first event.' })).toBeVisible();
		await expect(page.locator('aside.sidebar')).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'Primary mobile' })).toBeHidden();
		await noHorizontalOverflow(page, 'desktop overview');

		const accountButton = page.getByRole('button', { name: 'Appearance and shortcuts' });
		await accountButton.click();
		const popover = page.getByRole('dialog', { name: 'Appearance and shortcuts' });
		await expect(popover).toBeVisible();
		const lightBackground = await page.evaluate(() =>
			getComputedStyle(document.documentElement).getPropertyValue('--color-canvas').trim()
		);
		await popover.locator('.seg label').filter({ hasText: 'Dark' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
		const darkBackground = await page.evaluate(() =>
			getComputedStyle(document.documentElement).getPropertyValue('--color-canvas').trim()
		);
		expect(darkBackground).not.toBe(lightBackground);
		expect(await page.evaluate(() => localStorage.getItem('posthook:theme'))).toBe('dark');

		await page.keyboard.press('Escape');
		await expect(popover).toBeHidden();
		await expect(accountButton).toBeFocused();
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

		await accountButton.click();
		const reopened = page.getByRole('dialog', { name: 'Appearance and shortcuts' });
		await reopened.locator('.seg label').filter({ hasText: 'Light' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
		expect(await page.evaluate(() => localStorage.getItem('posthook:theme'))).toBe('light');
	});

	test('key routes in light and dark have no horizontal overflow or runtime errors', async ({
		page,
		app,
		receiver
	}) => {
		const seed = await seedRichData(app.baseURL, receiver, 'desktop');
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(`console: ${message.text()}`);
		});

		await page.goto('/');
		await waitForServiceWorker(page);
		for (const theme of ['light', 'dark'] as const) {
			await page.evaluate((value: string) => localStorage.setItem('posthook:theme', value), theme);
			for (const route of tourRoutes(seed)) {
				await page.goto(route);
				await expect(page.locator('main h1').first()).toBeVisible();
				await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
				await waitForSettled(page);
				await noHorizontalOverflow(page, `desktop ${theme} ${route}`);
			}
		}
		expect(errors).toEqual([]);
	});
});
