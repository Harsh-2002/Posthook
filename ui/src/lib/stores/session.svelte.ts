import { api, setCsrfToken } from '../api/client.ts';
import type { SessionState, User } from '../types.ts';

class SessionStore {
	state = $state<SessionState | 'unknown'>('unknown');
	user = $state<User | null>(null);
	expired = $state(false);

	async ready(): Promise<SessionState | 'unknown'> {
		try {
			const res = await api.session.get();
			this.state = res.state;
			this.user = res.user ?? null;
			setCsrfToken(res.csrf_token ?? null);
			if (res.state === 'signed_in') this.expired = false;
			return res.state;
		} catch {
			return 'unknown';
		}
	}

	async setup(setupToken: string, username: string, password: string): Promise<void> {
		const res = await api.session.setup({
			setup_token: setupToken,
			username,
			password
		});
		this.state = 'signed_in';
		this.user = res.user;
		this.expired = false;
		setCsrfToken(res.csrf_token);
	}

	async login(username: string, password: string): Promise<void> {
		const res = await api.session.login({ username, password });
		this.state = 'signed_in';
		this.user = res.user;
		this.expired = false;
		setCsrfToken(res.csrf_token);
	}

	async logout(): Promise<void> {
		try {
			await api.session.logout();
		} finally {
			this.state = 'signed_out';
			this.user = null;
			this.expired = false;
			setCsrfToken(null);
		}
	}

	/** Called by the API client on a 401 for authenticated requests. */
	expire(): void {
		this.state = 'signed_out';
		this.user = null;
		this.expired = true;
		setCsrfToken(null);
	}

	markSignedOut(): void {
		this.state = 'signed_out';
		this.user = null;
		this.expired = false;
		setCsrfToken(null);
	}
}

export const session = new SessionStore();
