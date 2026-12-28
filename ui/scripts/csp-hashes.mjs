import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const htmlUrl = new URL('../build/200.html', import.meta.url);
const html = await readFile(htmlUrl, 'utf8');

const scriptHashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
	(m) => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`
);

// Fail the build if unexpected inline scripts/styles appear (theme.js must stay external).
const inlineStyles = [...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)];
if (inlineStyles.length) {
	throw new Error('Unexpected inline <style> in 200.html; CSP would block or weaken it');
}

const csp = [
	"default-src 'self'",
	`script-src 'self' ${scriptHashes.join(' ')}`.trim(),
	"style-src 'self'",
	"style-src-attr 'unsafe-inline'",
	"img-src 'self' data:",
	"font-src 'self'",
	"connect-src 'self'",
	"worker-src 'self'",
	"manifest-src 'self'",
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'self'",
	"frame-ancestors 'none'"
].join('; ');

await writeFile(
	new URL('../build/csp-hashes.json', import.meta.url),
	JSON.stringify({ scriptHashes, csp }, null, 2) + '\n'
);
console.log(`CSP script hashes: ${scriptHashes.join(' ') || '(none)'}`);
