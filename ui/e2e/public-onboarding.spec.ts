import { api, expect, test } from './fixtures';
import {
	createEndpoint,
	ingest,
	listEvents,
	type EndpointCreated,
	type EndpointSummary
} from './helpers';

test.describe('public onboarding and endpoints', () => {
	test('empty overview onboards the first endpoint with a custom slug and live test event', async ({
		page,
		app
	}) => {
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Receive your first event.' })).toBeVisible();

		await page.locator('#ob-name').fill('First hook');
		await page.locator('#ob-slug').fill('first-hook');
		await page.locator('#ob-preset').selectOption('none');
		await page.getByRole('button', { name: 'Create endpoint' }).click();

		await expect(page.getByText('Your endpoint is live.')).toBeVisible();
		const onboarding = page.locator('.onboarding');
		await expect(onboarding).toContainText(`${app.baseURL}/first-hook`);
		await expect(onboarding).not.toContainText('/in/');

		await page.getByRole('button', { name: 'Send test event' }).click();
		await expect(page.getByText('Test event sent.')).toBeVisible();
		await expect(page.getByText('First event received.')).toBeVisible();

		await page.getByRole('link', { name: 'Open event' }).click();
		await expect(page).toHaveURL(/\/events\/[^/?]+$/);
		await expect(page.locator('.insp-path')).toHaveText('/first-hook');
	});

	test('create endpoint dialog validates slugs, creates custom and UUIDv7 endpoints', async ({
		page,
		app
	}) => {
		await page.goto('/endpoints');
		await expect(page.getByRole('heading', { name: 'Endpoints' })).toBeVisible();
		await expect(page.getByText('No endpoints yet')).toBeVisible();

		await page.getByRole('button', { name: 'Create endpoint' }).click();
		let dialog = page.getByRole('dialog', { name: 'New endpoint' });
		await expect(dialog).toBeVisible();

		await dialog.getByRole('button', { name: 'Create endpoint' }).click();
		await expect(dialog.locator('#new-ep-name-error')).toContainText(
			'Enter a name for the endpoint.'
		);
		await expect(dialog.locator('#new-ep-name')).toBeFocused();

		await dialog.locator('#new-ep-name').fill('Orders hook');
		await dialog.locator('#new-ep-slug').fill('Bad Slug');
		await dialog.getByRole('button', { name: 'Create endpoint' }).click();
		await expect(dialog.locator('#new-ep-slug-error')).toContainText(
			'Slug must start with a lowercase letter or number.'
		);

		await dialog.locator('#new-ep-slug').fill('api');
		await dialog.getByRole('button', { name: 'Create endpoint' }).click();
		await expect(dialog.locator('#new-ep-slug-error')).toContainText(
			'That slug is reserved by PostHook. Choose another.'
		);

		await dialog.locator('#new-ep-slug').fill('orders-hook');
		await dialog.getByRole('button', { name: 'Create endpoint' }).click();
		dialog = page.getByRole('dialog', { name: 'Endpoint created' });
		await expect(dialog).toBeVisible();
		await expect(dialog).toContainText(`${app.baseURL}/orders-hook`);
		await expect(dialog).toContainText('Signing secret');
		await dialog.getByRole('button', { name: 'Done' }).click();
		await expect(dialog).toBeHidden();

		await expect(page.getByRole('link', { name: 'Orders hook' })).toBeVisible();

		await page.getByRole('button', { name: 'New endpoint' }).click();
		dialog = page.getByRole('dialog', { name: 'New endpoint' });
		await dialog.locator('#new-ep-name').fill('Random hook');
		await dialog.locator('#new-ep-preset').selectOption('none');
		await dialog.getByRole('button', { name: 'Create endpoint' }).click();
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('link', { name: 'Random hook' })).toBeVisible();

		await page.getByRole('button', { name: 'New endpoint' }).click();
		dialog = page.getByRole('dialog', { name: 'New endpoint' });
		await dialog.locator('#new-ep-name').fill('Duplicate hook');
		await dialog.locator('#new-ep-slug').fill('orders-hook');
		await dialog.getByRole('button', { name: 'Create endpoint' }).click();
		await expect(dialog.locator('#new-ep-slug-error')).toContainText(
			'That ingress slug is already in use.'
		);
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(dialog).toBeHidden();

		const endpoints = (
			await api<{ data: EndpointSummary[] }>(app.baseURL, 'GET', '/api/v1/endpoints')
		).data;
		const custom = endpoints.find((endpoint) => endpoint.name === 'Orders hook');
		const random = endpoints.find((endpoint) => endpoint.name === 'Random hook');
		expect(custom?.slug).toBe('orders-hook');
		expect(custom?.ingress_url).toBe(`${app.baseURL}/orders-hook`);
		expect(random?.ingress_url).toBe(`${app.baseURL}/${random?.slug}`);
		expect(random?.slug).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
		);
		expect(custom?.ingress_url).not.toContain('/in/');
		expect(random?.ingress_url).not.toContain('/in/');
	});

	test('editing the ingress slug moves the URL and rotating retires it immediately', async ({
		page,
		app
	}) => {
		const created: EndpointCreated = await createEndpoint(app.baseURL, {
			name: 'Rename endpoint',
			slug: 'rename-old',
			verification_preset: 'none'
		});
		const endpoint = created.endpoint;

		const firstEvent = await ingest(app.baseURL, 'rename-old', '', {
			body: JSON.stringify({ step: 'before-rename' })
		});
		expect(firstEvent.status).toBe(202);

		await page.goto(`/endpoints/${endpoint.id}`);
		await expect(page.getByRole('heading', { name: 'Rename endpoint' })).toBeVisible();
		const ingressBox = page.locator('.ingress-box');
		await expect(ingressBox).toContainText(`${app.baseURL}/rename-old`);

		await page.getByRole('button', { name: 'Edit', exact: true }).click();
		const editDialog = page.getByRole('dialog', { name: 'Edit endpoint' });
		await expect(editDialog).toBeVisible();
		await editDialog.locator('#edit-slug').fill('rename-new');
		await editDialog.getByRole('button', { name: 'Save changes' }).click();
		await expect(editDialog).toBeHidden();
		await expect(ingressBox).toContainText(`${app.baseURL}/rename-new`);
		await expect(ingressBox).not.toContainText('/in/');

		expect((await ingest(app.baseURL, 'rename-old', '', { body: '{"old":true}' })).status).toBe(
			404
		);
		expect((await ingest(app.baseURL, 'rename-new', '', { body: '{"new":true}' })).status).toBe(
			202
		);

		await page.getByRole('button', { name: 'Rotate URL' }).click();
		const rotateDialog = page.getByRole('alertdialog', {
			name: 'Rotate ingress URL for “Rename endpoint”?'
		});
		await expect(rotateDialog).toBeVisible();
		await expect(rotateDialog).toContainText('current ingress URL stops working immediately');
		await rotateDialog.getByRole('button', { name: 'Rotate URL' }).click();
		await expect(rotateDialog).toBeHidden();

		await expect
			.poll(async () => {
				const res = await api<{ endpoint: EndpointSummary }>(
					app.baseURL,
					'GET',
					`/api/v1/endpoints/${endpoint.id}`
				);
				return res.endpoint.slug !== 'rename-new';
			})
			.toBe(true);
		const rotatedEndpoint = (
			await api<{ endpoint: EndpointSummary }>(
				app.baseURL,
				'GET',
				`/api/v1/endpoints/${endpoint.id}`
			)
		).endpoint;
		expect(rotatedEndpoint.ingress_url).toBe(`${app.baseURL}/${rotatedEndpoint.slug}`);
		expect(rotatedEndpoint.slug).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
		);
		await expect(ingressBox).toContainText(rotatedEndpoint.ingress_url);
		await expect(ingressBox).not.toContainText(`${app.baseURL}/rename-new`);
		await expect(ingressBox).not.toContainText('/in/');

		expect((await ingest(app.baseURL, 'rename-new', '', { body: '{"retired":true}' })).status).toBe(
			404
		);
		expect(
			(await ingest(app.baseURL, rotatedEndpoint.slug, '', { body: '{"rotated":true}' })).status
		).toBe(202);
		expect((await listEvents(app.baseURL, endpoint.id)).length).toBe(3);
	});
});
