export function setTitle(title: string): void {
	if (typeof document === 'undefined') return;
	document.title = title ? `${title} · Posthook` : 'Posthook';
}
