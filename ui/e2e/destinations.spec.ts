import { api, expect, test } from './fixtures';
import { patchSettings, type DestinationSummary } from './helpers';

test.describe('destinations', () => {
	test('validates plain HTTP destinations and the per-destination allow_http opt-in', async ({
		page,
		app,
		receiver
	}) => {
		const httpError =
			'Destination URLs must use https://. The owner can allow http for local services in Settings → Delivery & retries.';
		await page.goto('/destinations/new');
		await expect(page.getByRole('heading', { name: 'Add destination' })).toBeVisible();
		const allowHttp = page.getByRole('checkbox', {
			name: /Allow plain http:\/\/ for this destination/
		});
		await expect(allowHttp).toBeDisabled();
		await expect(page.getByText('Plain http is off for this instance.')).toBeVisible();

		await page.getByLabel('Name', { exact: true }).fill('Local receiver');
		await page.getByLabel('URL', { exact: true }).fill(receiver.url('/ok'));
		await expect(page.getByText(httpError)).toBeVisible();

		await patchSettings(app.baseURL, { allow_http_destinations: true });
		await page.reload();
		await expect(page.getByRole('heading', { name: 'Add destination' })).toBeVisible();
		const refreshedAllowHttp = page.getByRole('checkbox', {
			name: /Allow plain http:\/\/ for this destination/
		});
		await expect(refreshedAllowHttp).toBeEnabled();
		await page.getByLabel('Name', { exact: true }).fill('Local receiver');
		await page.getByLabel('URL', { exact: true }).fill(receiver.url('/ok'));
		await expect(page.getByText(httpError)).toBeVisible();
		await refreshedAllowHttp.check();
		await expect(page.getByText(httpError)).toHaveCount(0);
		await expect(
			page.getByText(
				'This URL uses plain http://. Only use it for local services on networks you trust.'
			)
		).toBeVisible();
	});

	test('creates, tests, edits, pauses, resumes, and deletes an HTTP destination', async ({
		page,
		app,
		receiver
	}) => {
		await patchSettings(app.baseURL, { allow_http_destinations: true });
		await page.goto('/destinations');
		await expect(page.getByRole('heading', { name: 'Destinations' })).toBeVisible();
		await expect(page.getByText('No destinations yet')).toBeVisible();
		await page.getByRole('link', { name: 'Add destination' }).first().click();
		await expect(page).toHaveURL(/\/destinations\/new$/);
		await expect(page.getByRole('heading', { name: 'Add destination' })).toBeVisible();

		await page.getByLabel('Name', { exact: true }).fill('Local receiver');
		await page.getByLabel('URL', { exact: true }).fill(receiver.url('/ok'));
		await page.getByLabel('Address policy').selectOption('private');
		await page
			.getByRole('checkbox', { name: /Allow plain http:\/\/ for this destination/ })
			.check();
		await page.getByRole('button', { name: 'Add destination' }).click();

		const createdDialog = page.getByRole('dialog', { name: 'Destination created' });
		await expect(createdDialog).toBeVisible();
		await expect(createdDialog).toContainText('Signing secret');
		await expect(createdDialog.locator('.secret-value')).not.toBeEmpty();
		await createdDialog.getByRole('button', { name: 'Done' }).click();
		await expect(createdDialog).toBeHidden();
		await expect(page).toHaveURL(/\/destinations\/[^/]+$/);
		await expect(page.getByRole('heading', { name: 'Local receiver' })).toBeVisible();
		const destinationId = new URL(page.url()).pathname.split('/').pop() ?? '';

		await page.getByRole('button', { name: 'Send test request' }).click();
		await expect(page.getByText(/200 OK/)).toBeVisible();
		const testRequest = await receiver.waitFor('/ok', 1);
		expect(testRequest.method).toBe('POST');
		expect(testRequest.body.length).toBeGreaterThan(0);

		await page.getByLabel('Name', { exact: true }).fill('Updated receiver');
		await page.getByRole('button', { name: 'Save destination' }).click();
		await expect(page.getByText('Destination saved.')).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Updated receiver' })).toBeVisible();
		let destination = (
			await api<{ destination: DestinationSummary }>(
				app.baseURL,
				'GET',
				`/api/v1/destinations/${destinationId}`
			)
		).destination;
		expect(destination.name).toBe('Updated receiver');
		expect(destination.allow_http).toBe(true);

		await page.getByRole('button', { name: 'Pause', exact: true }).click();
		await expect(page.getByText('Destination paused.')).toBeVisible();
		await expect(page.getByText('This destination is paused.')).toBeVisible();
		await expect
			.poll(async () => {
				destination = (
					await api<{ destination: DestinationSummary }>(
						app.baseURL,
						'GET',
						`/api/v1/destinations/${destinationId}`
					)
				).destination;
				return destination.paused;
			})
			.toBe(true);

		await page.getByRole('button', { name: 'Resume', exact: true }).click();
		await expect(page.getByText('Destination resumed.')).toBeVisible();
		await expect
			.poll(async () => {
				destination = (
					await api<{ destination: DestinationSummary }>(
						app.baseURL,
						'GET',
						`/api/v1/destinations/${destinationId}`
					)
				).destination;
				return destination.paused;
			})
			.toBe(false);

		await page.getByRole('button', { name: 'Delete destination…' }).click();
		const deleteDialog = page.getByRole('alertdialog', {
			name: 'Delete destination “Updated receiver”?'
		});
		await expect(deleteDialog).toBeVisible();
		await expect(deleteDialog).toContainText("This can't be undone.");
		await deleteDialog.getByRole('button', { name: 'Delete destination' }).click();
		await expect(deleteDialog).toBeHidden();
		await expect(page).toHaveURL(/\/destinations$/);
		await expect(page.getByRole('heading', { name: 'Destinations' })).toBeVisible();
		await expect(page.getByText('No destinations yet')).toBeVisible();
		expect((await fetch(`${app.baseURL}/api/v1/destinations/${destinationId}`)).status).toBe(404);
	});
});
