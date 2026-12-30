import { expect, test } from './fixtures';
import { createEndpoint, ingest, waitForEventCount } from './helpers';

test.describe('keyboard navigation and shortcuts', () => {
	test('skip link, list shortcuts, bulk replay shortcut, and Escape closing dialogs', async ({
		page,
		app
	}) => {
		const endpoint = (
			await createEndpoint(app.baseURL, {
				name: 'Keyboard endpoint',
				slug: 'keyboard-hook',
				verification_preset: 'none'
			})
		).endpoint;
		for (const index of [1, 2, 3]) {
			expect(
				(
					await ingest(app.baseURL, 'keyboard-hook', `/event-${index}`, {
						body: JSON.stringify({ index })
					})
				).status
			).toBe(202);
		}
		await waitForEventCount(app.baseURL, endpoint.id, 3);

		await page.goto(`/endpoints/${endpoint.id}`);
		await expect(page.locator('.toolbar p[role="status"]')).toHaveText('Showing 3 events');

		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.locator('#main')).toBeFocused();

		const rows = page.locator('.events-table [data-row-link]');
		await expect(rows).toHaveCount(3);
		await rows.nth(0).focus();
		await page.keyboard.press('j');
		await expect(rows.nth(1)).toBeFocused();
		await page.keyboard.press('j');
		await expect(rows.nth(2)).toBeFocused();
		await page.keyboard.press('k');
		await expect(rows.nth(1)).toBeFocused();

		const bulk = page.getByRole('region', { name: 'Bulk actions' });
		await page.keyboard.press('x');
		await expect(bulk).toContainText('1 selected');
		await expect(bulk.getByRole('button', { name: /Replay 1 event/ })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(bulk).toHaveCount(0);

		await rows.nth(1).focus();
		await page.keyboard.press('x');
		await expect(bulk).toContainText('1 selected');
		await page.keyboard.press('r');
		const replayDialog = page.getByRole('dialog', { name: 'Replay 1 event?' });
		await expect(replayDialog).toBeVisible();
		await expect(replayDialog).toContainText('Selected: 1 event.');
		await page.keyboard.press('Escape');
		await expect(replayDialog).toBeHidden();
		await expect(bulk).toContainText('1 selected');

		await page.getByRole('link', { name: 'Skip to content' }).focus();
		await page.keyboard.press('Enter');
		await expect(page.locator('#main')).toBeFocused();
	});
});
