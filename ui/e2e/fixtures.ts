import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Page } from '@playwright/test';

export type AccessMode = 'public' | 'private';

export interface AppServer {
	baseURL: string;
	port: number;
	dir: string;
	dbPath: string;
	binary: string;
	logs: () => string;
}

export interface ReceivedRequest {
	method: string;
	path: string;
	url: string;
	headers: IncomingMessage['headers'];
	body: string;
	at: number;
}

export interface MockReceiver {
	origin: string;
	requests: ReceivedRequest[];
	url: (pathname: string) => string;
	requestsFor: (pathname: string) => ReceivedRequest[];
	reset: () => void;
	waitFor: (pathname: string, count?: number, timeoutMs?: number) => Promise<ReceivedRequest>;
}

const dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dirname, '..', '..');

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveBinary(): string {
	const configured = process.env.POSTHOOK_BIN;
	const binary = configured ? path.resolve(process.cwd(), configured) : path.join(repoRoot, 'ph');
	if (!existsSync(binary)) {
		throw new Error(
			`PostHook binary not found at ${binary}. Build it with ./scripts/build.sh -o /tmp/opencode/agent-ui-ph and set POSTHOOK_BIN, or build ./ph.`
		);
	}
	return binary;
}

async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.unref();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			server.close((err) => (err ? reject(err) : resolve(port)));
		});
	});
}

async function stopChild(child: ChildProcess): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;
	child.kill('SIGTERM');
	const timeout = delay(3_000).then(() => 'timeout' as const);
	const exited = once(child, 'exit').then(() => 'exited' as const);
	if ((await Promise.race([exited, timeout])) === 'timeout') {
		child.kill('SIGKILL');
		await once(child, 'exit');
	}
}

async function startServer(
	access: AccessMode
): Promise<{ app: AppServer; stop: () => Promise<void> }> {
	const binary = resolveBinary();

	for (let attempt = 0; attempt < 3; attempt++) {
		const dir = mkdtempSync(path.join(os.tmpdir(), 'posthook-e2e-'));
		const dbPath = path.join(dir, 'posthook.db');
		const port = await freePort();
		const baseURL = `http://127.0.0.1:${port}`;
		const env: NodeJS.ProcessEnv = { ...process.env };
		for (const key of [
			'POSTHOOK_WEB_DIR',
			'POSTHOOK_MASTER_KEY',
			'POSTHOOK_API_KEY',
			'POSTHOOK_PUBLIC',
			'POSTHOOK_ACCESS',
			'POSTHOOK_BASE_URL'
		]) {
			delete env[key];
		}
		Object.assign(env, {
			POSTHOOK_ADDR: '127.0.0.1',
			POSTHOOK_PORT: String(port),
			POSTHOOK_DB: dbPath,
			POSTHOOK_BASE_URL: baseURL,
			POSTHOOK_ACCESS: access
		});
		const child = spawn(binary, [], {
			cwd: dir,
			env,
			stdio: ['ignore', 'pipe', 'pipe']
		});
		let log = '';
		let exited = false;
		let exitDetail = '';
		child.stdout.on('data', (chunk: Buffer) => {
			log = (log + chunk.toString()).slice(-200_000);
		});
		child.stderr.on('data', (chunk: Buffer) => {
			log = (log + chunk.toString()).slice(-200_000);
		});
		child.once('exit', (code, signal) => {
			exited = true;
			exitDetail = `exit code ${code ?? 'null'}, signal ${signal ?? 'none'}`;
		});

		const stop = async () => {
			await stopChild(child);
			rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
		};

		const deadline = Date.now() + 15_000;
		while (Date.now() < deadline) {
			if (exited) break;
			try {
				const res = await fetch(`${baseURL}/healthz`);
				if (res.ok) {
					const body = (await res.json()) as { ok?: boolean };
					if (body.ok) {
						return {
							app: {
								baseURL,
								port,
								dir,
								dbPath,
								binary,
								logs: () => log
							},
							stop
						};
					}
				}
			} catch {
				// Server is still starting.
			}
			await delay(40);
		}

		await stop();
		if (attempt === 2) {
			throw new Error(
				`PostHook (${access}) did not become healthy: ${exitDetail || 'health check timed out'}\n${log}`
			);
		}
		if (!exitDetail.includes('Address already in use')) await delay(100);
	}

	throw new Error('Unable to start PostHook');
}

async function startReceiver(): Promise<{ receiver: MockReceiver; close: () => Promise<void> }> {
	const requests: ReceivedRequest[] = [];
	const hits = new Map<string, number>();
	let origin = '';

	const handler = (req: IncomingMessage, res: ServerResponse) => {
		const chunks: Buffer[] = [];
		req.on('data', (chunk: Buffer) => chunks.push(chunk));
		req.on('end', () => {
			const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
			const body = Buffer.concat(chunks).toString('utf8');
			requests.push({
				method: req.method ?? 'GET',
				path: pathname,
				url: req.url ?? '/',
				headers: req.headers,
				body,
				at: Date.now()
			});
			const count = (hits.get(pathname) ?? 0) + 1;
			hits.set(pathname, count);
			const headers = { 'content-type': 'application/json', connection: 'close' };
			if (pathname === '/fail') {
				res.writeHead(500, headers);
				res.end(JSON.stringify({ ok: false, error: 'mock failure' }));
			} else if (pathname === '/recover' && count === 1) {
				res.writeHead(503, headers);
				res.end(JSON.stringify({ ok: false, error: 'try once more' }));
			} else {
				res.writeHead(200, headers);
				res.end(JSON.stringify({ ok: true, path: pathname, count }));
			}
		});
	};

	const server = createServer(handler);
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => resolve());
	});
	const address = server.address();
	const port = typeof address === 'object' && address ? address.port : 0;
	origin = `http://127.0.0.1:${port}`;

	const receiver: MockReceiver = {
		origin,
		requests,
		url: (pathname) => `${origin}${pathname}`,
		requestsFor: (pathname) => requests.filter((request) => request.path === pathname),
		reset: () => {
			requests.length = 0;
			hits.clear();
		},
		waitFor: async (pathname, count = 1, timeoutMs = 10_000) => {
			const deadline = Date.now() + timeoutMs;
			while (Date.now() < deadline) {
				const matches = requests.filter((request) => request.path === pathname);
				if (matches.length >= count) return matches[count - 1];
				await delay(40);
			}
			throw new Error(`Timed out waiting for ${count} request(s) to ${pathname}`);
		}
	};

	const close = async () => {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	};

	return { receiver, close };
}

export async function api<T = unknown>(
	baseURL: string,
	method: string,
	path: string,
	body?: unknown
): Promise<T> {
	const headers: Record<string, string> = { Accept: 'application/json' };
	const init: RequestInit = { method, headers };
	if (body !== undefined) {
		headers['Content-Type'] = 'application/json';
		init.body = JSON.stringify(body);
	}
	const res = await fetch(`${baseURL}${path}`, init);
	if (res.status === 204) return undefined as T;
	const text = await res.text();
	let data: unknown;
	try {
		data = text ? JSON.parse(text) : null;
	} catch {
		data = text;
	}
	if (!res.ok) {
		throw new Error(`${method} ${path} failed (${res.status}): ${text}`);
	}
	return data as T;
}

export const test = base.extend<{
	access: AccessMode;
	app: AppServer;
	receiver: MockReceiver;
}>({
	access: ['public', { option: true }],
	app: async ({ access }, use) => {
		const { app, stop } = await startServer(access);
		try {
			await use(app);
		} finally {
			await stop();
		}
	},
	baseURL: async ({ app }, use) => {
		await use(app.baseURL);
	},
	// eslint-disable-next-line no-empty-pattern
	receiver: async ({}, use) => {
		const { receiver, close } = await startReceiver();
		try {
			await use(receiver);
		} finally {
			await close();
		}
	}
});

export { expect };
export type { Page };
