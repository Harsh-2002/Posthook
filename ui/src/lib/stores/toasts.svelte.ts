export type ToastTone = 'info' | 'success';

export interface Toast {
	id: number;
	message: string;
	tone: ToastTone;
}

class ToastStore {
	items = $state<Toast[]>([]);
	private seq = 0;
	private timers = new Map<number, ReturnType<typeof setTimeout>>();

	push(message: string, tone: ToastTone = 'info', durationMs = 4000): number {
		const id = ++this.seq;
		this.items = [...this.items, { id, message, tone }].slice(-3);
		this.timers.set(
			id,
			setTimeout(() => this.dismiss(id), durationMs)
		);
		return id;
	}

	dismiss(id: number): void {
		const timer = this.timers.get(id);
		if (timer) clearTimeout(timer);
		this.timers.delete(id);
		this.items = this.items.filter((t) => t.id !== id);
	}

	success(message: string): void {
		this.push(message, 'success');
	}
}

export const toasts = new ToastStore();
