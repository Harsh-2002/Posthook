import { expect, test } from './fixtures';
import { createEndpoint, ingest, waitForEventCount } from './helpers';

test.describe('command palette and responsive event filters', () => {
	test('opens with Ctrl/Cmd+K, searches, and runs navigation and actions', async ({
		page,
		app
	}) => {
		const endpoint = (
			await createEndpoint(app.baseURL, {
				name: 'Palette target',
				slug: 'palette-target',
				verification_preset: 'none'
			})
		).endpoint;
		const marker = 'palette-search-token-42';
		expect(
			(
				await ingest(app.baseURL, 'palette-target', '/hooks/incoming', {
					body: JSON.stringify({ marker })
				})
			).status
		).toBe(202);
		const events = await waitForEventCount(app.baseURL, endpoint.id, 1);

		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();

		await page.keyboard.press('ControlOrMeta+k');
		const palette = page.getByRole('dialog', { name: 'Jump to' });
		await expect(palette).toBeVisible();
		const input = palette.getByRole('combobox');
		await expect(input).toBeFocused();
		await expect(palette.getByRole('option', { name: /Overview/ })).toHaveAttribute(
			'aria-selected',
			'true'
		);

		await input.fill('palette target');
		await expect(palette.getByRole('option', { name: /Palette target/ })).toBeVisible();
		await input.press('Enter');
		await expect(page).toHaveURL(new RegExp(`/endpoints/${endpoint.id}$`));
		await expect(page.getByRole('heading', { name: 'Palette target', level: 1 })).toBeVisible();

		// Sidebar trigger reopens it; event search resolves through the API.
		await page.getByRole('button', { name: /Search and commands/ }).click();
		await expect(palette).toBeVisible();
		await expect(input).toBeFocused();
		await input.fill(marker);
		const eventOption = palette.getByRole('option', { name: /\/hooks\/incoming/ });
		await expect(eventOption).toBeVisible({ timeout: 5_000 });
		await eventOption.click();
		await expect(page).toHaveURL(new RegExp(`/events/${events[0].id}$`));
		await expect(page.locator('body')).toContainText(marker);

		// Action: keyboard shortcuts opens the shortcuts dialog.
		await page.keyboard.press('ControlOrMeta+k');
		await expect(palette).toBeVisible();
		await input.fill('keyboard shortcuts');
		await palette.getByRole('option', { name: /Keyboard shortcuts/ }).click();
		const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
		await expect(shortcuts).toBeVisible();
		await expect(shortcuts).toContainText('Open the command palette');
		await page.keyboard.press('Escape');
		await expect(shortcuts).toBeHidden();

		// Action: New endpoint routes to the list and opens the create dialog.
		await page.keyboard.press('ControlOrMeta+k');
		await expect(palette).toBeVisible();
		await input.fill('new endpoint');
		await input.press('Enter');
		await expect(page).toHaveURL(/\/endpoints$/);
		await expect(page.getByRole('dialog', { name: 'New endpoint' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog', { name: 'New endpoint' })).toBeHidden();

		// Copy base URL and theme actions provide immediate feedback.
		await page.keyboard.press('ControlOrMeta+k');
		await expect(palette).toBeVisible();
		await input.fill('copy base url');
		await input.press('Enter');
		await expect(page.getByText('Base URL copied.')).toBeVisible();

		await page.keyboard.press('ControlOrMeta+k');
		await expect(palette).toBeVisible();
		await input.fill('theme');
		await input.press('Enter');
		await expect(page.locator('html')).toHaveAttribute('data-theme', /light|dark/);
		const afterToggle = await page.locator('html').getAttribute('data-theme');
		await page.keyboard.press('ControlOrMeta+k');
		await expect(palette).toBeVisible();
		await input.fill('theme');
		await input.press('Enter');
		await expect(page.locator('html')).not.toHaveAttribute('data-theme', afterToggle!);
	});

	test('no results state and Escape close the palette', async ({ page }) => {
		await page.goto('/endpoints');
		await expect(page.getByRole('heading', { name: 'Endpoints', level: 1 })).toBeVisible();
		await page.getByRole('button', { name: /Search and commands/ }).click();
		const palette = page.getByRole('dialog', { name: 'Jump to' });
		const input = palette.getByRole('combobox');
		await expect(input).toBeFocused();
		await input.fill('zzzz-no-match-xyz');
		await expect(palette.getByText(/No matches for/)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(palette).toBeHidden();
	});
});

test.describe('mobile command palette and event filter sheet', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

	test('top bar opens the palette and event filters live in a bottom sheet', async ({
		page,
		app
	}) => {
		const endpoint = (
			await createEndpoint(app.baseURL, {
				name: 'Mobile filter target',
				slug: 'mobile-filter',
				verification_preset: 'none'
			})
		).endpoint;
		expect(
			(
				await ingest(app.baseURL, 'mobile-filter', '/mobile-get', {
					method: 'GET'
				})
			).status
		).toBe(202);
		expect(
			(
				await ingest(app.baseURL, 'mobile-filter', '/mobile-post', {
					body: JSON.stringify({ ok: true })
				})
			).status
		).toBe(202);
		await waitForEventCount(app.baseURL, endpoint.id, 2);

		await page.goto(`/endpoints/${endpoint.id}`);
		await expect(
			page.getByRole('heading', { name: 'Mobile filter target', level: 1 })
		).toBeVisible();
		await expect(page.locator('.mobile-cards [data-row-link]')).toHaveCount(2);
		await expect(page.getByLabel('Search events')).toBeVisible();
		await expect(page.getByLabel('Event type')).toBeHidden();

		await page.getByRole('button', { name: /^Filters/ }).click();
		const sheet = page.getByRole('dialog', { name: 'Filter events' });
		await expect(sheet).toBeVisible();
		await expect(sheet.getByLabel('Event type')).toBeVisible();
		await sheet.getByLabel('Method').selectOption('POST');
		await expect(page.locator('.mobile-cards [data-row-link]')).toHaveCount(1);
		await expect(page.locator('.mobile-cards')).toContainText('/mobile-post');
		await expect(page.locator('.mobile-cards')).not.toContainText('/mobile-get');
		await expect(page.getByRole('button', { name: /^Filters/ })).toContainText('1');
		await sheet.getByRole('button', { name: 'Done' }).click();
		await expect(sheet).toBeHidden();
		await expect(page.locator('.mobile-cards [data-row-link]')).toHaveCount(1);

		await page.getByRole('button', { name: /^Filters/ }).click();
		await expect(sheet).toBeVisible();
		await sheet.getByRole('button', { name: 'Clear filters' }).click();
		await expect(page.locator('.mobile-cards [data-row-link]')).toHaveCount(2);
		await sheet.getByRole('button', { name: 'Done' }).click();
		await expect(sheet).toBeHidden();

		await page.getByRole('button', { name: /Search and commands/ }).click();
		const palette = page.getByRole('dialog', { name: 'Jump to' });
		await expect(palette).toBeVisible();
		await expect(palette.getByRole('combobox')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(palette).toBeHidden();
		await expect(page.getByRole('button', { name: /Search and commands/ })).toBeFocused();
	});
});
