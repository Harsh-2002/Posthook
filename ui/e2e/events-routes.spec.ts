import { api, expect, test } from './fixtures';
import {
	createEndpoint,
	createHttpDestination,
	createRoute,
	githubSignature,
	ingest,
	listDeliveries,
	listEvents,
	localInputValue,
	waitForEventCount
} from './helpers';

test.describe('endpoint events and routes', () => {
	test('event search and filters stay in sync with the URL and restore after reload', async ({
		page,
		app
	}) => {
		const created = await createEndpoint(app.baseURL, {
			name: 'GitHub events',
			slug: 'events-hook',
			verification_preset: 'github',
			reject_invalid: false
		});
		const secret = created.secret ?? '';
		const body = JSON.stringify({ order_id: 'alpha-needle', amount: 42 });
		expect(
			(
				await ingest(app.baseURL, 'events-hook', '/orders?source=shop', {
					headers: {
						'x-github-event': 'push',
						'x-github-delivery': 'delivery-alpha',
						'x-hub-signature-256': githubSignature(secret, body),
						'x-custom-header': 'header-needle'
					},
					body
				})
			).status
		).toBe(202);
		expect(
			(
				await ingest(app.baseURL, 'events-hook', '/health?probe=1', {
					method: 'GET',
					headers: { 'x-github-event': 'ping', 'x-github-delivery': 'delivery-ping' }
				})
			).status
		).toBe(202);
		expect(
			(
				await ingest(app.baseURL, 'events-hook', '/notes?source=api', {
					headers: { 'x-github-event': 'notes', 'x-github-delivery': 'delivery-beta' },
					body: JSON.stringify({ note: 'beta-marker' })
				})
			).status
		).toBe(202);
		await waitForEventCount(app.baseURL, created.endpoint.id, 3);

		await page.goto(`/endpoints/${created.endpoint.id}`);
		await expect(page.getByRole('heading', { name: 'GitHub events' })).toBeVisible();
		const count = page.locator('.toolbar p[role="status"]');
		await expect(count).toHaveText('Showing 3 events');

		await page.locator('#events-search').fill('alpha-needle');
		await expect(page).toHaveURL(/[?&]q=alpha-needle/);
		await expect(count).toHaveText('Showing 1 event');
		await expect(page.getByRole('link', { name: '/events-hook/orders' })).toBeVisible();
		await expect(page.getByRole('link', { name: '/events-hook/notes' })).toHaveCount(0);

		await page.locator('#events-type').fill('ping');
		await expect(page).toHaveURL(/event_type=ping/);
		await expect(page.getByText('No events match these filters.')).toBeVisible();
		let params = new URL(page.url()).searchParams;
		expect(params.get('q')).toBe('alpha-needle');
		expect(params.get('event_type')).toBe('ping');

		await page.getByRole('button', { name: 'Clear filters' }).last().click();
		await expect(count).toHaveText('Showing 3 events');
		await expect(page).not.toHaveURL(/q=|event_type=/);

		await page.locator('#events-search').fill('beta-marker');
		await page.locator('#events-method').selectOption('POST');
		await expect(page).toHaveURL(/method=POST/);
		await expect(count).toHaveText('Showing 1 event');
		await expect(page.getByRole('link', { name: '/events-hook/notes' })).toBeVisible();

		await page.locator('#events-sig').selectOption('invalid');
		await expect(page).toHaveURL(/sig=invalid/);
		await expect(count).toHaveText('Showing 1 event');

		await page.locator('#events-range').selectOption('24h');
		await expect(page).toHaveURL(/range=24h/);
		await expect(count).toHaveText('Showing 1 event');

		await page.locator('#events-range').selectOption('custom');
		await expect(page.locator('#events-from')).toBeVisible();
		await expect(page).toHaveURL(/range=custom/);
		const from = localInputValue(new Date(Date.now() - 10 * 60_000));
		const to = localInputValue(new Date(Date.now() + 10 * 60_000));
		await page.locator('#events-from').fill(from);
		await page.locator('#events-to').fill(to);
		await expect.poll(() => new URL(page.url()).searchParams.get('from')).toBe(from);
		await expect.poll(() => new URL(page.url()).searchParams.get('to')).toBe(to);
		await expect(count).toHaveText('Showing 1 event');

		await page.reload();
		await expect(page.locator('#events-search')).toHaveValue('beta-marker');
		await expect(page.locator('#events-type')).toHaveValue('');
		await expect(page.locator('#events-method')).toHaveValue('POST');
		await expect(page.locator('#events-sig')).toHaveValue('invalid');
		await expect(page.locator('#events-range')).toHaveValue('custom');
		await expect(page.locator('#events-from')).toHaveValue(from);
		await expect(page.locator('#events-to')).toHaveValue(to);
		await expect(count).toHaveText('Showing 1 event');
		await expect(page.getByRole('link', { name: '/events-hook/notes' })).toBeVisible();

		params = new URL(page.url()).searchParams;
		expect(params.get('q')).toBe('beta-marker');
		expect(params.get('method')).toBe('POST');
		expect(params.get('sig')).toBe('invalid');
		expect(params.get('range')).toBe('custom');
	});

	test('event inspector switches tabs, copies cURL, and replays through an enabled route', async ({
		page,
		context,
		browserName,
		app,
		receiver
	}) => {
		const created = await createEndpoint(app.baseURL, {
			name: 'Inspector endpoint',
			slug: 'detail-hook',
			verification_preset: 'github',
			reject_invalid: false
		});
		const secret = created.secret ?? '';
		const destination = await createHttpDestination(app.baseURL, {
			name: 'Receiver ok',
			url: receiver.url('/ok')
		});
		await createRoute(app.baseURL, {
			endpoint_id: created.endpoint.id,
			name: 'All events',
			destination_ids: [destination.destination.id]
		});
		const body = JSON.stringify({ order_id: 'alpha-needle', amount: 42 });
		expect(
			(
				await ingest(app.baseURL, 'detail-hook', '/orders?source=shop', {
					headers: {
						'x-github-event': 'push',
						'x-github-delivery': 'delivery-alpha',
						'x-hub-signature-256': githubSignature(secret, body),
						'x-custom-header': 'header-needle'
					},
					body
				})
			).status
		).toBe(202);
		const events = await waitForEventCount(app.baseURL, created.endpoint.id, 1);
		const event = events[0];
		await expect
			.poll(async () => {
				const deliveries = await listDeliveries(app.baseURL, { event_id: event.id });
				return deliveries[0]?.status;
			})
			.toBe('delivered');

		await page.goto(`/events/${event.id}`);
		await expect(page.locator('.insp-path')).toHaveText('/detail-hook/orders');
		const panel = page.getByRole('tabpanel');
		const bodyTab = page.getByRole('tab', { name: 'Body' });
		await expect(bodyTab).toHaveAttribute('aria-selected', 'true');
		await expect(panel).toContainText('alpha-needle');

		await bodyTab.focus();
		await page.keyboard.press('ArrowRight');
		await expect(page.getByRole('tab', { name: /Headers/ })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(panel).toContainText(/x-custom-header/i);
		await expect(panel).toContainText('header-needle');

		await page.getByRole('tab', { name: /Query/ }).click();
		await expect(panel).toContainText('source');
		await expect(panel).toContainText('shop');

		await page.getByRole('tab', { name: /Fan-out/ }).click();
		await expect(panel).toContainText('Receiver ok');
		await expect(panel).toContainText('Delivered');

		if (browserName === 'chromium') {
			await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
		}
		await page.getByRole('button', { name: 'Copy as cURL' }).click();
		await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
		let clipboard: string | null = null;
		try {
			clipboard = await page.evaluate(() => navigator.clipboard.readText());
		} catch (error) {
			test.info().annotations.push({
				type: 'clipboard-read',
				description: `Clipboard read not available in this engine: ${String(error)}`
			});
		}
		if (clipboard !== null) {
			expect(clipboard).toContain('curl -X POST');
			expect(clipboard).toContain('/detail-hook/orders?source=shop');
			expect(clipboard).toContain('alpha-needle');
		}

		await page.getByRole('button', { name: 'Replay', exact: true }).click();
		const replayDialog = page.getByRole('dialog', { name: 'Replay this event?' });
		await expect(replayDialog).toBeVisible();
		await expect(replayDialog.getByRole('checkbox', { name: /All events/ })).toBeChecked();
		await replayDialog.getByRole('button', { name: 'Replay event' }).click();
		await expect(replayDialog).toBeHidden();
		await expect(page.getByText('Replay queued: 1 new delivery.')).toBeVisible();
		await expect
			.poll(async () => (await listDeliveries(app.baseURL, { event_id: event.id })).length)
			.toBe(2);
		await expect(page.getByRole('tab', { name: /Fan-out \(2\)/ })).toBeVisible();
	});

	test('route creation previews the filter and discards dirty edits with confirmation', async ({
		page,
		app,
		receiver
	}) => {
		const endpoint = (
			await createEndpoint(app.baseURL, {
				name: 'Route endpoint',
				slug: 'route-hook',
				verification_preset: 'none'
			})
		).endpoint;
		const destination = await createHttpDestination(app.baseURL, {
			name: 'Orders receiver',
			url: receiver.url('/ok')
		});
		expect(
			(await ingest(app.baseURL, 'route-hook', '/orders', { body: '{"kind":"order"}' })).status
		).toBe(202);
		expect((await ingest(app.baseURL, 'route-hook', '/health', { method: 'GET' })).status).toBe(
			202
		);
		await waitForEventCount(app.baseURL, endpoint.id, 2);

		await page.goto(`/endpoints/${endpoint.id}?tab=routes`);
		await expect(page.getByRole('heading', { name: 'Route endpoint' })).toBeVisible();
		await expect(page.getByText('No routes yet')).toBeVisible();
		await page.getByRole('button', { name: 'Create route' }).click();
		await expect(page.getByRole('heading', { name: 'New route' })).toBeVisible();

		const preview = page.locator('.preview-box');
		await expect(preview).toContainText('Matches 2 of the last 2 events.', { timeout: 8_000 });
		await page.locator('#route-name').fill('Orders only');
		await page.getByRole('button', { name: 'Add condition' }).click();
		await expect(preview).toContainText('Matches 1 of the last 2 events.', { timeout: 8_000 });
		await expect(preview).toContainText('/route-hook/orders');

		await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
		let discard = page.getByRole('alertdialog', { name: 'Discard unsaved route changes?' });
		await expect(discard).toBeVisible();
		await discard.getByRole('button', { name: 'Cancel' }).click();
		await expect(discard).toBeHidden();
		await expect(page.locator('#route-name')).toHaveValue('Orders only');

		await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
		discard = page.getByRole('alertdialog', { name: 'Discard unsaved route changes?' });
		await discard.getByRole('button', { name: 'Discard changes' }).click();
		await expect(page.getByRole('heading', { name: 'New route' })).toBeHidden();
		await expect(page.getByText('No routes yet')).toBeVisible();

		await page.getByRole('button', { name: 'Create route' }).click();
		await page.locator('#route-name').fill('Orders only');
		await page.getByRole('button', { name: 'Add condition' }).click();
		await expect(preview).toContainText('Matches 1 of the last 2 events.', { timeout: 8_000 });
		await page.getByRole('checkbox', { name: /Orders receiver/ }).check();
		await page.getByRole('button', { name: 'Create route', exact: true }).click();

		await expect(page.getByRole('heading', { name: 'New route' })).toBeHidden();
		const routeRow = page.locator('.route-row').filter({ hasText: 'Orders only' });
		await expect(routeRow).toBeVisible();
		await expect(routeRow).toContainText('method equals POST');
		await expect(routeRow).toContainText('Orders receiver');
		await expect(page.getByText('1 route · 1 enabled')).toBeVisible();

		const routes = await api<{
			data: {
				name: string;
				filter?: { conditions: { field: string; op: string; value?: string }[] };
				destination_ids: string[];
			}[];
		}>(app.baseURL, 'GET', `/api/v1/routes?endpoint_id=${endpoint.id}`);
		expect(routes.data).toHaveLength(1);
		expect(routes.data[0].name).toBe('Orders only');
		expect(routes.data[0].filter?.conditions[0]).toMatchObject({
			field: 'method',
			op: 'equals',
			value: 'POST'
		});
		expect(routes.data[0].destination_ids).toEqual([destination.destination.id]);
	});

	test('route editing guards tab navigation, discards, and then saves a rename', async ({
		page,
		app,
		receiver
	}) => {
		const endpoint = (
			await createEndpoint(app.baseURL, {
				name: 'Route edit endpoint',
				slug: 'route-edit-hook',
				verification_preset: 'none'
			})
		).endpoint;
		const destination = await createHttpDestination(app.baseURL, {
			name: 'Orders receiver',
			url: receiver.url('/ok')
		});
		await createRoute(app.baseURL, {
			endpoint_id: endpoint.id,
			name: 'Orders only',
			destination_ids: [destination.destination.id]
		});

		await page.goto(`/endpoints/${endpoint.id}?tab=routes`);
		const routeRow = page.locator('.route-row').filter({ hasText: 'Orders only' });
		await expect(routeRow).toBeVisible();
		await routeRow.getByRole('button', { name: 'Edit' }).click();
		await expect(page.getByRole('heading', { name: 'Edit route: Orders only' })).toBeVisible();
		await page.locator('#route-name').fill('Orders renamed');

		const sections = page.getByRole('navigation', { name: 'Endpoint sections' });
		const eventsTab = sections.getByRole('link', { name: /^Events/ });
		await eventsTab.click();
		let discard = page.getByRole('alertdialog', { name: 'Discard unsaved route changes?' });
		await expect(discard).toBeVisible();
		await discard.getByRole('button', { name: 'Cancel' }).click();
		await expect(discard).toBeHidden();
		expect(new URL(page.url()).searchParams.get('tab')).toBe('routes');
		await expect(page.locator('#route-name')).toHaveValue('Orders renamed');

		await eventsTab.click();
		discard = page.getByRole('alertdialog', { name: 'Discard unsaved route changes?' });
		await discard.getByRole('button', { name: 'Discard changes' }).click();
		await expect(page).not.toHaveURL(/tab=routes/);
		await expect(page.getByRole('region', { name: 'Events' })).toBeVisible();

		await sections.getByRole('link', { name: /^Routes/ }).click();
		const unchangedRow = page.locator('.route-row').filter({ hasText: 'Orders only' });
		await expect(unchangedRow).toBeVisible();
		await unchangedRow.getByRole('button', { name: 'Edit' }).click();
		await page.locator('#route-name').fill('Orders renamed');
		await page.getByRole('button', { name: 'Save route' }).click();
		await expect(page.getByRole('heading', { name: 'Edit route: Orders only' })).toBeHidden();
		await expect(page.locator('.route-row').filter({ hasText: 'Orders renamed' })).toBeVisible();

		const routes = await api<{ data: { name: string }[] }>(
			app.baseURL,
			'GET',
			`/api/v1/routes?endpoint_id=${endpoint.id}`
		);
		expect(routes.data.map((route) => route.name)).toEqual(['Orders renamed']);
		expect(await listEvents(app.baseURL, endpoint.id)).toHaveLength(0);
	});
});
