import { api, expect, test } from './fixtures';
import { createEndpoint, localInputValue, type EndpointSummary } from './helpers';

test.describe('API keys, audit log, and not found', () => {
	test('creates an API key, reveals the token once, and revokes it', async ({ page, app }) => {
		await page.goto('/api-keys');
		await expect(page.getByRole('heading', { name: 'API keys' })).toBeVisible();
		await expect(page.getByText('No API keys yet')).toBeVisible();
		await page.getByRole('button', { name: 'Create API key' }).first().click();
		let dialog = page.getByRole('dialog', { name: 'Create API key' });
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'Create key' }).click();
		await expect(dialog.locator('#key-name-error')).toContainText('Enter a name for the key.');

		await dialog.locator('#key-name').fill('CI deploy');
		await dialog.getByRole('radio', { name: 'Read-only' }).check();
		await dialog.locator('#key-expiry').selectOption('30');
		await dialog.getByRole('button', { name: 'Create key' }).click();

		dialog = page.getByRole('dialog', { name: 'API key created' });
		await expect(dialog).toBeVisible();
		const token = (await dialog.locator('.secret-value').textContent())?.trim() ?? '';
		expect(token).toMatch(/^phk_[A-Za-z0-9_-]+$/);
		await expect(dialog).toContainText("won't be shown again");
		await dialog.getByRole('button', { name: 'Done' }).click();
		await expect(dialog).toBeHidden();
		await expect(page.getByText('API key created.')).toBeVisible();
		await expect(page.locator('body')).not.toContainText(token);

		const row = page
			.locator('.table-wrap.hide-until-wide tbody tr')
			.filter({ hasText: 'CI deploy' });
		await expect(row).toBeVisible();
		await expect(row).toContainText('Read');
		const keys = await api<{
			data: { id: string; name: string; scopes: string[]; revoked_at_ms: number | null }[];
		}>(app.baseURL, 'GET', '/api/v1/api-keys');
		const key = keys.data.find((entry) => entry.name === 'CI deploy');
		expect(key?.scopes).toEqual(['read']);
		expect(key?.revoked_at_ms).toBeNull();

		await row.getByRole('button', { name: 'Revoke' }).click();
		const revokeDialog = page.getByRole('alertdialog', { name: 'Revoke “CI deploy”?' });
		await expect(revokeDialog).toBeVisible();
		await expect(revokeDialog).toContainText("This can't be undone.");
		await revokeDialog.getByRole('button', { name: 'Revoke key' }).click();
		await expect(revokeDialog).toBeHidden();
		await expect(row).toContainText('Revoked');
		await expect(row.getByRole('button', { name: 'Revoke' })).toHaveCount(0);

		const after = await api<{
			data: { id: string; revoked_at_ms: number | null }[];
		}>(app.baseURL, 'GET', '/api/v1/api-keys');
		expect(after.data.find((entry) => entry.id === key?.id)?.revoked_at_ms).not.toBeNull();
	});

	test('audit log filters by action, actor, and time range with URL sync and empty state', async ({
		page,
		app
	}) => {
		const created = await createEndpoint(app.baseURL, {
			name: 'Audit endpoint',
			slug: 'audit-hook',
			verification_preset: 'none'
		});
		await api(app.baseURL, 'PATCH', `/api/v1/endpoints/${created.endpoint.id}`, {
			name: 'Audit endpoint renamed'
		});
		await api<{ endpoint: EndpointSummary }>(
			app.baseURL,
			'POST',
			`/api/v1/endpoints/${created.endpoint.id}/rotate-url`,
			{}
		);

		await page.goto('/audit');
		await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
		const rows = page.locator('.table-wrap.hide-until-wide tbody tr');
		await expect(rows.filter({ hasText: 'endpoint.create' }).first()).toBeVisible();
		await expect(rows.filter({ hasText: 'endpoint.update' }).first()).toBeVisible();
		await expect(rows.filter({ hasText: 'endpoint.rotate_url' }).first()).toBeVisible();

		await page.locator('#audit-action').fill('endpoint.create');
		await expect(page).toHaveURL(/action=endpoint\.create/);
		await expect(rows).toHaveCount(1);
		await expect(rows.first()).toContainText('endpoint.create');
		await expect(rows.filter({ hasText: 'endpoint.rotate_url' })).toHaveCount(0);

		await page.locator('#audit-actor').selectOption('public');
		await expect(page).toHaveURL(/actor_type=public/);
		await expect(rows).toHaveCount(1);

		await page.locator('#audit-actor').selectOption('owner');
		await expect(page).toHaveURL(/actor_type=owner/);
		await expect(page.getByText('No audit entries match these filters.')).toBeVisible();
		await page.getByRole('button', { name: 'Clear filters' }).last().click();
		await expect(rows.filter({ hasText: 'endpoint.rotate_url' }).first()).toBeVisible();
		await expect(page).not.toHaveURL(/action=|actor_type=|range=/);

		await page.locator('#audit-range').selectOption('15m');
		await expect(page).toHaveURL(/range=15m/);
		await expect(rows.filter({ hasText: 'endpoint.create' }).first()).toBeVisible();

		await page.locator('#audit-range').selectOption('custom');
		await expect(page.locator('#audit-from')).toBeVisible();
		await expect(page).toHaveURL(/range=custom/);
		const from = localInputValue(new Date(Date.now() - 10 * 60_000));
		const to = localInputValue(new Date(Date.now() + 10 * 60_000));
		await page.locator('#audit-from').fill(from);
		await page.locator('#audit-to').fill(to);
		await expect.poll(() => new URL(page.url()).searchParams.get('from')).toBe(from);
		await expect.poll(() => new URL(page.url()).searchParams.get('to')).toBe(to);
		await expect(rows.filter({ hasText: 'endpoint.create' }).first()).toBeVisible();

		await page.reload();
		await expect(page.locator('#audit-action')).toHaveValue('');
		await expect(page.locator('#audit-actor')).toHaveValue('');
		await expect(page.locator('#audit-range')).toHaveValue('custom');
		await expect(page.locator('#audit-from')).toHaveValue(from);
		await expect(page.locator('#audit-to')).toHaveValue(to);
		await expect(rows.filter({ hasText: 'endpoint.create' }).first()).toBeVisible();
	});

	test('unknown console routes render the in-shell not found page', async ({ page }) => {
		await page.goto('/definitely-not-a-real-page');
		await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
		await expect(page.getByText("That page doesn't exist, or it was moved.")).toBeVisible();
		await page.getByRole('link', { name: 'Go to Overview' }).click();
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByRole('heading', { name: 'Receive your first event.' })).toBeVisible();
	});
});
