// Build-versioned service worker: embeds a precache list of hashed build assets plus the
// public shell files. Never includes HTML navigations, API responses, or private data.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const buildDir = new URL('../build/', import.meta.url);
const template = await readFile(new URL('./sw.template.js', import.meta.url), 'utf8');

async function walk(dir, base = '') {
	const out = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const rel = path.posix.join(base, entry.name);
		if (entry.isDirectory()) out.push(...(await walk(new URL(entry.name + '/', dir), rel)));
		else out.push('/' + rel);
	}
	return out;
}

const immutable = (await walk(new URL('_app/immutable/', buildDir), '_app/immutable'))
	.filter((p) => !p.endsWith('.map'))
	.sort();
const shell = [
	'/offline.html',
	'/offline.css',
	'/manifest.webmanifest',
	'/favicon.svg',
	'/favicon-32.png',
	'/apple-touch-icon.png',
	'/icons/icon-192.png',
	'/icons/icon-512.png',
	'/icons/icon-maskable-512.png'
];
const assets = [...new Set([...shell, ...immutable])];
const version = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 12);

const sw = template
	.replace('__POSTHOOK_VERSION__', version)
	.replace('__POSTHOOK_ASSETS__', JSON.stringify(assets, null, '\t'));

await writeFile(new URL('sw.js', buildDir), sw);
console.log(`Service worker: version ${version}, ${assets.length} precached shell assets`);
