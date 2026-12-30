import { expect, test } from './fixtures';
import { getSettings } from './helpers';

test.describe('settings', () => {
	test('validates, saves, and discards each server settings section', async ({ page, app }) => {
		await page.goto('/settings');
		await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
		await expect(page.locator('#set-base-url')).toBeVisible();
		await expect(page.locator('#set-base-url')).toHaveValue(app.baseURL);

		const instance = page.locator('#instance');
		await page.locator('#set-base-url').fill('ftp://not-http');
		await instance.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.locator('#set-base-url-error')).toContainText(
			'Base URL must start with http:// or https://.'
		);
		await expect(instance).toContainText('Unsaved changes');
		await instance.getByRole('button', { name: 'Discard' }).click();
		await expect(page.locator('#set-base-url')).toHaveValue(app.baseURL);
		await expect(page.locator('#set-base-url-error')).toHaveCount(0);
		await expect(instance).not.toContainText('Unsaved changes');

		await page.locator('#set-base-url').fill(`${app.baseURL}/`);
		await instance.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(instance.locator('.inline-ok')).toContainText('Saved.');
		await expect(page.locator('#set-base-url')).toHaveValue(app.baseURL);

		const retention = page.locator('#retention');
		await page.locator('#set-event-retention').fill('0');
		await retention.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.locator('#set-event-retention-error')).toContainText(
			'Event retention must be between 1 and 365.'
		);
		await page.locator('#set-event-retention').fill('45');
		await retention.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(retention.locator('.inline-ok')).toContainText('Saved.');
		await expect.poll(async () => (await getSettings(app.baseURL)).event_retention_days).toBe(45);

		await page.locator('#set-dead-retention').fill('99');
		await expect(retention).toContainText('Unsaved changes');
		await retention.getByRole('button', { name: 'Discard' }).click();
		await expect(page.locator('#set-dead-retention')).toHaveValue('30');
		await expect(retention).not.toContainText('Unsaved changes');

		const delivery = page.locator('#delivery');
		await page.locator('#set-max-attempts').fill('99');
		await delivery.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.locator('#set-max-attempts-error')).toContainText(
			'Max attempts must be between 1 and 12.'
		);
		await page.locator('#set-max-attempts').fill('3');
		await page.locator('#set-base-delay').fill('2');
		await page.locator('#set-max-delay').fill('60');
		await delivery.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(delivery.locator('.inline-ok')).toContainText('Saved.');
		await expect
			.poll(async () => {
				const settings = await getSettings(app.baseURL);
				return {
					max_attempts: settings.max_attempts,
					base_delay_ms: settings.base_delay_ms,
					max_delay_ms: settings.max_delay_ms
				};
			})
			.toEqual({ max_attempts: 3, base_delay_ms: 2000, max_delay_ms: 60_000 });

		const signing = page.locator('#signing');
		await page.locator('#set-signature-header').fill('bad header');
		await signing.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.locator('#set-signature-header-error')).toContainText(
			'Header names can use letters, numbers, and hyphens.'
		);
		await page.locator('#set-signature-header').fill('X-Custom-Signature');
		await page.locator('#set-timestamp-header').fill('X-Custom-Timestamp');
		await signing.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(signing.locator('.inline-ok')).toContainText('Saved.');
		await expect
			.poll(async () => {
				const settings = await getSettings(app.baseURL);
				return [settings.signature_header, settings.timestamp_header];
			})
			.toEqual(['X-Custom-Signature', 'X-Custom-Timestamp']);
	});
});
