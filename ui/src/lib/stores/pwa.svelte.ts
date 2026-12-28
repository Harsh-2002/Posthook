/**
 * PWA shell registration + update waiting state. The worker never activates on its own while
 * the app is open; Settings/About, the sidebar, and the mobile More sheet offer Reload.
 */
interface BeforeInstallPromptEvent extends Event {
	prompt: () => Promise<void>;
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

class PwaStore {
	supported = $state(false);
	updateReady = $state(false);
	offlineReady = $state(false);
	standalone = $state(false);
	installAvailable = $state(false);
	private waiting: ServiceWorker | null = null;
	private registration: ServiceWorkerRegistration | null = null;
	private installPrompt: BeforeInstallPromptEvent | null = null;
	private reloadRequested = false;
	private started = false;

	init(): void {
		if (this.started || typeof window === 'undefined') return;
		this.started = true;
		this.standalone =
			window.matchMedia('(display-mode: standalone)').matches ||
			(window.navigator as unknown as { standalone?: boolean }).standalone === true;

		window.addEventListener('beforeinstallprompt', (event) => {
			event.preventDefault();
			this.installPrompt = event as BeforeInstallPromptEvent;
			this.installAvailable = true;
		});
		window.addEventListener('appinstalled', () => {
			this.installAvailable = false;
			this.installPrompt = null;
		});

		if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
		this.supported = true;

		navigator.serviceWorker.addEventListener('controllerchange', () => {
			if (this.reloadRequested) window.location.reload();
		});

		if (document.readyState === 'complete') {
			void this.register();
		} else {
			window.addEventListener('load', () => {
				void this.register();
			});
		}
	}

	private async register(): Promise<void> {
		try {
			const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
			this.registration = reg;
			if (reg.waiting) {
				this.waiting = reg.waiting;
				this.updateReady = true;
			} else if (navigator.serviceWorker.controller === null) {
				// First install: the current build becomes the active shell.
				this.offlineReady = true;
			}
			reg.addEventListener('updatefound', () => {
				const installing = reg.installing;
				if (!installing) return;
				installing.addEventListener('statechange', () => {
					if (installing.state === 'installed' && navigator.serviceWorker.controller) {
						this.waiting = installing;
						this.updateReady = true;
					}
				});
			});
		} catch {
			this.supported = false;
		}
	}

	reloadForUpdate(): void {
		const waiting = this.waiting ?? this.registration?.waiting ?? null;
		if (!waiting) {
			window.location.reload();
			return;
		}
		this.reloadRequested = true;
		waiting.postMessage('SKIP_WAITING');
	}

	async checkForUpdate(): Promise<void> {
		try {
			await this.registration?.update();
		} catch {
			// offline: ignore
		}
	}

	async promptInstall(): Promise<void> {
		if (!this.installPrompt) return;
		await this.installPrompt.prompt();
		const choice = await this.installPrompt.userChoice;
		if (choice.outcome !== 'accepted') this.installPrompt = null;
		this.installAvailable = false;
	}
}

export const pwa = new PwaStore();
