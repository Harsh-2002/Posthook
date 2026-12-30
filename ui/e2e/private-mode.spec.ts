import { expect, test } from './fixtures';

test.describe('private mode', () => {
	test.use({ access: 'private' });

	test('setup, onboarding, password change, mobile sign-out, login errors, and session expiry', async ({
		page,
		context,
		app
	}) => {
		const initialPassword = 'initial-passphrase-123';
		const rotatedPassword = 'rotated-passphrase-456';
		const onboarding = page.locator('.onboarding');

		await page.goto('/');
		await expect(page).toHaveURL(/\/setup$/);
		await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();

		await page.getByRole('button', { name: 'Create account' }).click();
		await expect(page.locator('#setup-username-error')).toContainText('Enter a username.');
		await expect(page.locator('#setup-password-error')).toContainText(
			'Passwords need at least 12 characters.'
		);

		await page.locator('#setup-username').fill('Bad User');
		await page.locator('#setup-password').fill(initialPassword);
		await page.locator('#setup-confirm').fill('mismatch');
		await page.getByRole('button', { name: 'Create account' }).click();
		await expect(page.locator('#setup-username-error')).toContainText(
			'Usernames use 3–32 lowercase letters, numbers, dots, dashes, or underscores.'
		);
		await expect(page.locator('#setup-confirm-error')).toContainText('Passwords do not match.');

		await page.locator('#setup-username').fill('owner');
		await page.locator('#setup-confirm').fill(initialPassword);
		await page.getByRole('button', { name: 'Create account' }).click();
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByRole('heading', { name: 'Receive your first event.' })).toBeVisible();

		await page.locator('#ob-name').fill('Private hook');
		await page.locator('#ob-slug').fill('private-hook');
		await page.locator('#ob-preset').selectOption('none');
		await page.getByRole('button', { name: 'Create endpoint' }).click();
		await expect(page.getByText('Your endpoint is live.')).toBeVisible();
		await expect(onboarding).toContainText(`${app.baseURL}/private-hook`);
		await expect(onboarding).not.toContainText('/in/');
		await page.getByRole('button', { name: 'Send test event' }).click();
		await expect(page.getByText('Test event sent.')).toBeVisible();
		await expect(page.getByText('First event received.')).toBeVisible();

		await page.goto('/settings');
		await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
		const account = page.locator('#account');
		await expect(account).toBeVisible();

		await account.locator('#set-current-password').fill(initialPassword);
		await account.locator('#set-new-password').fill('short');
		await account.locator('#set-confirm-password').fill('short');
		await account.getByRole('button', { name: 'Change password' }).click();
		await expect(account.locator('#set-new-password-error')).toContainText(
			'New password must be at least 12 characters.'
		);

		await account.locator('#set-new-password').fill(rotatedPassword);
		await account.locator('#set-confirm-password').fill('different-passphrase-456');
		await account.getByRole('button', { name: 'Change password' }).click();
		await expect(account.locator('#set-confirm-password-error')).toContainText(
			'New password and confirmation do not match.'
		);

		await account.locator('#set-new-password').fill(initialPassword);
		await account.locator('#set-confirm-password').fill(initialPassword);
		await account.getByRole('button', { name: 'Change password' }).click();
		await expect(account.locator('#set-new-password-error')).toContainText(
			'New password must be different from the current password.'
		);

		await account.locator('#set-current-password').fill(initialPassword);
		await account.locator('#set-new-password').fill(rotatedPassword);
		await account.locator('#set-confirm-password').fill(rotatedPassword);
		await account.getByRole('button', { name: 'Change password' }).click();
		await expect(account.locator('.inline-ok')).toContainText('Password changed.');

		await page.setViewportSize({ width: 390, height: 844 });
		const mobileNav = page.getByRole('navigation', { name: 'Primary mobile' });
		await mobileNav.getByRole('button', { name: 'More' }).click();
		const moreDialog = page.getByRole('dialog', { name: 'More' });
		await expect(moreDialog).toBeVisible();
		await moreDialog.getByRole('button', { name: 'Sign out' }).click();
		await expect(page).toHaveURL(/\/login$/);
		await expect(
			page.getByRole('heading', { name: 'Sign in to your PostHook instance.' })
		).toBeVisible();

		await page.locator('#login-username').fill('owner');
		await page.locator('#login-password').fill(initialPassword);
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await expect(page.getByText("That username and password don't match.")).toBeVisible();
		await expect(page.locator('#login-password')).toHaveValue('');
		await expect(page.locator('#login-password')).toBeFocused();

		await page.setViewportSize({ width: 1280, height: 800 });
		await page.locator('#login-password').fill(rotatedPassword);
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();

		const apiResponses: string[] = [];
		page.on('response', (response) => {
			const url = new URL(response.url());
			if (url.pathname.startsWith('/api/v1/')) {
				apiResponses.push(`${response.request().method()} ${url.pathname}`);
			}
		});
		await page.goto('/settings');
		await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
		await expect(page.locator('#set-base-url')).toHaveValue(app.baseURL);
		await expect
			.poll(() => apiResponses.filter((entry) => entry === 'GET /api/v1/overview').length)
			.toBeGreaterThanOrEqual(2);
		const sessionCookie = (await context.cookies()).find((cookie) => cookie.name === 'ph_session');
		expect(sessionCookie).toBeTruthy();
		const cookieHeader = `ph_session=${sessionCookie!.value}`;
		const sessionRes = await fetch(`${app.baseURL}/api/v1/session`, {
			headers: { cookie: cookieHeader }
		});
		const sessionBody = (await sessionRes.json()) as { csrf_token?: string };
		const logoutRes = await fetch(`${app.baseURL}/api/v1/session`, {
			method: 'DELETE',
			headers: {
				cookie: cookieHeader,
				'x-posthook-csrf': sessionBody.csrf_token ?? ''
			}
		});
		expect(logoutRes.status).toBe(204);
		await page.locator('#set-event-retention').fill('44');
		await page.locator('#retention').getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page).toHaveURL(/\/login\?/);
		const loginQuery = new URL(page.url()).searchParams;
		expect(loginQuery.get('next')).toBe('/settings');
		expect(loginQuery.get('expired')).toBe('1');
		await expect(page.getByText('Your session ended. Sign in again to continue.')).toBeVisible();

		await page.locator('#login-username').fill('owner');
		await page.locator('#login-password').fill(rotatedPassword);
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await expect(page).toHaveURL(/\/settings$/);
		await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
	});
});
