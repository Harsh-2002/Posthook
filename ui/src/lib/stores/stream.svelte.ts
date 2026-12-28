import { untrack } from 'svelte';

/**
 * One shared EventSource connection to /api/v1/stream. Screens subscribe with watchStream()
 * and react to pushed server events; there is no interval polling in the console.
 */
export type StreamEventName =
	'ready' | 'resync' | 'event.received' | 'delivery.updated' | 'config.updated';

export interface StreamEvent {
	type: StreamEventName;
	data: unknown;
	id: string;
	at: number;
}

export type StreamStatus = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'offline';

type Listener = (event: StreamEvent) => void;

class StreamStore {
	status = $state<StreamStatus>('idle');
	private connectedOnce = false;
	private source: EventSource | null = null;
	private listeners = new Set<Listener>();
	private refs = 0;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private retryDelay = 1000;
	private windowBound = false;

	private bindWindow(): void {
		if (this.windowBound || typeof window === 'undefined') return;
		this.windowBound = true;
		window.addEventListener('online', () => {
			if (this.refs > 0) {
				this.clearRetry();
				this.connect();
			}
		});
		window.addEventListener('offline', () => {
			this.status = 'offline';
		});
	}

	private clearRetry(): void {
		if (this.retryTimer) clearTimeout(this.retryTimer);
		this.retryTimer = null;
	}

	private closeSource(): void {
		if (this.source) {
			this.source.close();
			this.source = null;
		}
	}

	private connect(): void {
		if (typeof window === 'undefined' || this.refs === 0) return;
		this.bindWindow();
		this.clearRetry();
		this.closeSource();
		if (typeof EventSource === 'undefined') {
			this.status = 'offline';
			return;
		}
		this.status = this.connectedOnce ? 'reconnecting' : 'connecting';
		const es = new EventSource('/api/v1/stream');
		this.source = es;

		const dispatch = (type: StreamEventName) => (raw: Event) => {
			const msg = raw as MessageEvent<string>;
			let data: unknown = null;
			if (typeof msg.data === 'string' && msg.data.length > 0) {
				try {
					data = JSON.parse(msg.data);
				} catch {
					data = msg.data;
				}
			}
			const event: StreamEvent = { type, data, id: msg.lastEventId || '', at: Date.now() };
			this.status = 'live';
			this.connectedOnce = true;
			this.retryDelay = 1000;
			for (const listener of [...this.listeners]) listener(event);
		};

		for (const name of [
			'ready',
			'resync',
			'event.received',
			'delivery.updated',
			'config.updated'
		] as const) {
			es.addEventListener(name, dispatch(name));
		}
		es.onopen = () => {
			if (this.source === es) {
				this.status = 'live';
				this.connectedOnce = true;
			}
		};
		es.onerror = () => {
			if (this.source !== es) return;
			if (typeof navigator !== 'undefined' && navigator.onLine === false) {
				this.status = 'offline';
			} else {
				this.status = 'reconnecting';
			}
			// EventSource reconnects by itself while CONNECTING. If the browser closed it
			// (for example after an HTTP error), reopen with a small bounded backoff.
			if (es.readyState === EventSource.CLOSED) {
				this.closeSource();
				if (this.refs > 0) {
					this.status = 'reconnecting';
					const delay = this.retryDelay;
					this.retryDelay = Math.min(this.retryDelay * 2, 15000);
					this.retryTimer = setTimeout(() => {
						this.retryTimer = null;
						this.connect();
					}, delay);
				}
			}
		};
	}

	/** Subscribe to selected event names (plus ready/resync for reconnect consistency). */
	watch(
		types: StreamEventName[],
		handler: (event: StreamEvent) => void,
		debounceMs = 80
	): () => void {
		const wanted = new Set<StreamEventName>([...types, 'ready', 'resync']);
		let timer: ReturnType<typeof setTimeout> | null = null;
		let pending: StreamEvent | null = null;
		let lastReady: 'ready' | 'resync' | null = null;
		const listener: Listener = (event) => {
			if (!wanted.has(event.type)) return;
			if (event.type === 'ready' || event.type === 'resync') {
				if (lastReady === event.type) return;
				lastReady = event.type;
			} else {
				lastReady = null;
			}
			pending = event;
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => {
				timer = null;
				const next = pending;
				pending = null;
				if (next) handler(next);
			}, debounceMs);
		};
		this.listeners.add(listener);
		this.refs += 1;
		if (!this.source && !this.retryTimer) untrack(() => this.connect());
		return () => {
			this.listeners.delete(listener);
			if (timer) clearTimeout(timer);
			this.refs = Math.max(0, this.refs - 1);
			if (this.refs === 0) {
				this.clearRetry();
				this.closeSource();
				this.status = 'idle';
			}
		};
	}
}

export const stream = new StreamStore();

export function watchStream(
	types: StreamEventName[],
	handler: (event: StreamEvent) => void,
	debounceMs = 80
): () => void {
	return stream.watch(types, handler, debounceMs);
}

export function streamStatusLabel(status: StreamStatus): string {
	switch (status) {
		case 'live':
			return 'Live';
		case 'connecting':
			return 'Connecting…';
		case 'reconnecting':
			return 'Reconnecting…';
		case 'offline':
			return 'Offline';
		default:
			return 'Connecting…';
	}
}
