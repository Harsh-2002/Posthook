import { api, expect, test } from './fixtures';
import {
	createEndpoint,
	createHttpDestination,
	createRoute,
	ingest,
	listDeliveries,
	patchSettings,
	waitForEventCount,
	type DeliverySummary
} from './helpers';

test.describe('deliveries and dead letters', () => {
	test('retries a failing destination to dead, shows attempt snapshots, and retries or sends again', async ({
		page,
		app,
		receiver
	}) => {
		await patchSettings(app.baseURL, {
			allow_http_destinations: true,
			max_attempts: 2,
			base_delay_ms: 1000,
			max_delay_ms: 30_000,
			request_timeout_ms: 5000,
			honor_retry_after: false
		});
		const endpoint = (
			await createEndpoint(app.baseURL, {
				name: 'Delivery endpoint',
				slug: 'delivery-hook',
				verification_preset: 'none'
			})
		).endpoint;
		const okDestination = await createHttpDestination(app.baseURL, {
			name: 'Receiver ok',
			url: receiver.url('/ok')
		});
		const failDestination = await createHttpDestination(app.baseURL, {
			name: 'Receiver failing',
			url: receiver.url('/fail')
		});
		await createRoute(app.baseURL, {
			endpoint_id: endpoint.id,
			name: 'Fan out both',
			destination_ids: [okDestination.destination.id, failDestination.destination.id]
		});

		const body = JSON.stringify({ order_id: 'delivery-needle', total: 99 });
		expect(
			(
				await ingest(app.baseURL, 'delivery-hook', '/orders?source=test', {
					headers: { 'x-test-header': 'delivery-header' },
					body
				})
			).status
		).toBe(202);
		const events = await waitForEventCount(app.baseURL, endpoint.id, 1);
		const eventId = events[0].id;

		let deliveries: DeliverySummary[] = [];
		await expect
			.poll(
				async () => {
					deliveries = await listDeliveries(app.baseURL, { event_id: eventId });
					return deliveries.map((delivery) => delivery.status).sort();
				},
				{ timeout: 15_000 }
			)
			.toEqual(['dead', 'delivered']);
		const delivered = deliveries.find((delivery) => delivery.status === 'delivered')!;
		const dead = deliveries.find((delivery) => delivery.status === 'dead')!;
		expect(dead.attempts_total).toBe(2);
		expect(dead.max_attempts).toBe(2);
		expect(dead.last_http_status).toBe(500);
		expect(dead.dead_reason).toBe('retries_exhausted');

		const okRequests = receiver.requestsFor('/ok');
		const failRequests = receiver.requestsFor('/fail');
		expect(okRequests).toHaveLength(1);
		expect(failRequests).toHaveLength(2);
		expect(okRequests[0].method).toBe('POST');
		expect(okRequests[0].body).toBe(body);
		expect(okRequests[0].headers['content-type']).toContain('application/json');
		expect(okRequests[0].headers['x-posthook-event']).toBe(eventId);
		expect(okRequests[0].headers['x-posthook-delivery']).toBe(delivered.id);
		expect(okRequests[0].url).toBe('/ok');
		expect(failRequests[1].url).toBe('/fail');
		expect(failRequests[1].body).toBe(body);

		await page.goto('/deliveries');
		await expect(page.getByRole('heading', { name: 'Deliveries' })).toBeVisible();
		const desktopRows = page.locator('.table-wrap.hide-until-wide tbody tr');
		await expect(desktopRows).toHaveCount(2);
		await expect(desktopRows.filter({ hasText: 'Receiver ok' })).toContainText('Delivered');
		await expect(desktopRows.filter({ hasText: 'Receiver failing' })).toContainText('Dead');

		await page.locator('#del-status').selectOption('dead');
		await expect(desktopRows).toHaveCount(1);
		await expect(desktopRows.first()).toContainText('Receiver failing');
		await expect(page.getByText('Showing 1 delivery')).toBeVisible();
		await page.locator('#del-status').selectOption('delivered');
		await expect(desktopRows).toHaveCount(1);
		await expect(desktopRows.first()).toContainText('Receiver ok');
		await page.getByRole('button', { name: 'Clear filters' }).click();
		await expect(desktopRows).toHaveCount(2);

		await page.goto(`/deliveries/${dead.id}`);
		await expect(page.getByRole('heading', { name: 'Receiver failing' })).toBeVisible();
		const attemptHeading = page.locator('#attempt-title');
		await expect(attemptHeading).toContainText('Attempt 2');
		await expect(attemptHeading).toContainText('500');
		const attemptPanel = page.locator('[aria-labelledby="attempt-title"]');
		await expect(attemptPanel).toContainText('mock failure');
		await expect(attemptPanel).toContainText('Request');
		await expect(page.getByRole('button', { name: 'Attempt 1' })).toBeVisible();
		await page.getByRole('button', { name: 'Attempt 1' }).click();
		await expect(attemptHeading).toContainText('Attempt 1');
		await expect(attemptPanel).toContainText('mock failure');

		await page.getByRole('button', { name: 'Retry now' }).click();
		await expect.poll(() => receiver.requestsFor('/fail').length, { timeout: 10_000 }).toBe(3);
		await expect
			.poll(async () => {
				const res = await api<{ delivery: DeliverySummary }>(
					app.baseURL,
					'GET',
					`/api/v1/deliveries/${dead.id}`
				);
				return res.delivery.status;
			})
			.toBe('dead');
		await expect(page.getByText('500', { exact: false }).first()).toBeVisible();
		await expect(page.getByRole('button', { name: 'Attempt 3' })).toBeVisible();

		await page.goto(`/deliveries/${delivered.id}`);
		await expect(page.getByRole('heading', { name: 'Receiver ok' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Send again' })).toBeVisible();
		await page.getByRole('button', { name: 'Send again' }).click();
		const sendAgain = page.getByRole('alertdialog', { name: 'Send this delivery again?' });
		await expect(sendAgain).toBeVisible();
		await expect(sendAgain).toContainText('The destination may process it twice.');
		await sendAgain.getByRole('button', { name: 'Cancel' }).click();
		await expect(sendAgain).toBeHidden();
		expect(receiver.requestsFor('/ok')).toHaveLength(1);

		await page.getByRole('button', { name: 'Send again' }).click();
		const sendAgainConfirm = page.getByRole('alertdialog', {
			name: 'Send this delivery again?'
		});
		await sendAgainConfirm.getByRole('button', { name: 'Send again' }).click();
		await expect(sendAgainConfirm).toBeHidden();
		await expect.poll(() => receiver.requestsFor('/ok').length, { timeout: 10_000 }).toBe(2);
		await expect(page.getByRole('button', { name: 'Attempt 2' })).toBeVisible();
		await expect
			.poll(async () => {
				const res = await api<{ delivery: DeliverySummary }>(
					app.baseURL,
					'GET',
					`/api/v1/deliveries/${delivered.id}`
				);
				return res.delivery.status;
			})
			.toBe('delivered');
	});

	test('stopping retries moves a waiting delivery to dead letters and bulk actions confirm', async ({
		page,
		app,
		receiver
	}) => {
		await patchSettings(app.baseURL, {
			allow_http_destinations: true,
			max_attempts: 3,
			base_delay_ms: 8000,
			max_delay_ms: 30_000,
			request_timeout_ms: 5000,
			honor_retry_after: false
		});
		const endpoint = (
			await createEndpoint(app.baseURL, {
				name: 'Stop retries endpoint',
				slug: 'stop-hook',
				verification_preset: 'none'
			})
		).endpoint;
		const failDestination = await createHttpDestination(app.baseURL, {
			name: 'Slow failing receiver',
			url: receiver.url('/fail')
		});
		await createRoute(app.baseURL, {
			endpoint_id: endpoint.id,
			name: 'Fail only',
			destination_ids: [failDestination.destination.id]
		});
		expect(
			(
				await ingest(app.baseURL, 'stop-hook', '/retry', {
					body: JSON.stringify({ stop_me: true })
				})
			).status
		).toBe(202);
		const events = await waitForEventCount(app.baseURL, endpoint.id, 1);
		const eventId = events[0].id;

		let delivery: DeliverySummary | null = null;
		await expect
			.poll(
				async () => {
					const list = await listDeliveries(app.baseURL, { event_id: eventId });
					delivery = list[0] ?? null;
					return delivery?.status;
				},
				{ timeout: 10_000 }
			)
			.toBe('retrying');

		await page.goto('/dead-letters');
		await expect(page.getByText('No dead letters')).toBeVisible();

		const retrying = delivery as unknown as DeliverySummary;
		await page.goto(`/deliveries/${retrying.id}`);
		await expect(page.getByRole('heading', { name: 'Slow failing receiver' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Stop retries' })).toBeVisible();
		await page.getByRole('button', { name: 'Stop retries' }).click();
		const stopDialog = page.getByRole('alertdialog', { name: 'Stop retrying this delivery?' });
		await expect(stopDialog).toBeVisible();
		await expect(stopDialog).toContainText('moves to dead letters');
		await stopDialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(stopDialog).toBeHidden();
		expect(
			(
				await api<{ delivery: DeliverySummary }>(
					app.baseURL,
					'GET',
					`/api/v1/deliveries/${retrying.id}`
				)
			).delivery.status
		).toBe('retrying');

		await page.getByRole('button', { name: 'Stop retries' }).click();
		const stopConfirm = page.getByRole('alertdialog', { name: 'Stop retrying this delivery?' });
		await stopConfirm.getByRole('button', { name: 'Stop retries' }).click();
		await expect(stopConfirm).toBeHidden();
		await expect(
			page.getByText('Retries stopped. The delivery moved to dead letters.')
		).toBeVisible();
		await expect
			.poll(async () => {
				const res = await api<{ delivery: DeliverySummary }>(
					app.baseURL,
					'GET',
					`/api/v1/deliveries/${retrying.id}`
				);
				return res.delivery.status;
			})
			.toBe('dead');
		expect(receiver.requestsFor('/fail')).toHaveLength(1);

		await page.goto('/dead-letters');
		await expect(page.getByRole('heading', { name: 'Dead letters' })).toBeVisible();
		const deadRow = page.locator('.table-wrap.hide-until-wide tbody tr').first();
		await expect(deadRow).toContainText('Slow failing receiver');
		await expect(deadRow).toContainText('Stopped by operator');
		await deadRow.getByRole('checkbox').check();

		const bulk = page.getByRole('region', { name: 'Bulk actions' });
		await expect(bulk).toContainText('1 selected');
		await bulk.getByRole('button', { name: 'Retry 1 delivery' }).click();
		const retryDialog = page.getByRole('alertdialog', { name: 'Retry 1 delivery?' });
		await expect(retryDialog).toBeVisible();
		await expect(retryDialog).toContainText('Slow failing receiver');
		await retryDialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(retryDialog).toBeHidden();
		await expect(deadRow).toBeVisible();

		await bulk.getByRole('button', { name: 'Delete 1 dead letter' }).click();
		const deleteDialog = page.getByRole('alertdialog', { name: 'Delete 1 dead letter?' });
		await expect(deleteDialog).toBeVisible();
		await expect(deleteDialog).toContainText("This can't be undone.");
		await deleteDialog.getByRole('button', { name: 'Delete 1 dead letter' }).click();
		await expect(deleteDialog).toBeHidden();
		await expect(page.getByText('No dead letters', { exact: true }).first()).toBeVisible();
		expect(await listDeliveries(app.baseURL, { status: 'dead' })).toHaveLength(0);
	});
});
