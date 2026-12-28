export function sanitizeFilename(name: string): string {
	return name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120) || 'download';
}

export function downloadBlob(
	filename: string,
	content: BlobPart,
	type = 'application/octet-stream'
): void {
	const blob = new Blob([content], { type });
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = sanitizeFilename(filename);
	link.rel = 'noopener';
	document.body.appendChild(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(
	filename: string,
	text: string,
	type = 'text/plain;charset=utf-8'
): void {
	downloadBlob(filename, text, type);
}

export function downloadJson(filename: string, value: unknown): void {
	downloadBlob(filename, JSON.stringify(value, null, 2) + '\n', 'application/json');
}

export async function copyText(text: string): Promise<boolean> {
	try {
		if (navigator.clipboard && window.isSecureContext) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		// fall through to legacy path
	}
	try {
		const ta = document.createElement('textarea');
		ta.value = text;
		ta.setAttribute('readonly', '');
		ta.style.position = 'fixed';
		ta.style.top = '-1000px';
		document.body.appendChild(ta);
		ta.select();
		const ok = document.execCommand('copy');
		ta.remove();
		return ok;
	} catch {
		return false;
	}
}
