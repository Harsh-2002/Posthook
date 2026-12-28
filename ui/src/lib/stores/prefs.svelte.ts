import type { ThemePref, TimestampDisplay } from '../types.ts';

const THEME_KEY = 'posthook:theme';
const PREFS_KEY = 'posthook:prefs';

interface StoredPrefs {
	timestampDisplay?: TimestampDisplay;
	listShortcuts?: boolean;
}

interface ThemeBridge {
	apply: (pref: ThemePref) => void;
	resolve: (pref: ThemePref) => 'light' | 'dark';
}

function themeBridge(): ThemeBridge | null {
	if (typeof window === 'undefined') return null;
	return (window as unknown as { __posthookTheme?: ThemeBridge }).__posthookTheme ?? null;
}

function systemDark(): boolean {
	return typeof window !== 'undefined' && window.matchMedia
		? window.matchMedia('(prefers-color-scheme: dark)').matches
		: false;
}

class PrefsStore {
	theme = $state<ThemePref>('system');
	resolved = $state<'light' | 'dark'>('light');
	timestampDisplay = $state<TimestampDisplay>('local');
	listShortcuts = $state(true);
	initialized = false;

	init(): void {
		if (this.initialized || typeof window === 'undefined') return;
		this.initialized = true;
		try {
			const savedTheme = localStorage.getItem(THEME_KEY);
			if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
				this.theme = savedTheme;
			}
			const raw = localStorage.getItem(PREFS_KEY);
			if (raw) {
				const parsed = JSON.parse(raw) as StoredPrefs;
				if (parsed.timestampDisplay === 'utc' || parsed.timestampDisplay === 'local') {
					this.timestampDisplay = parsed.timestampDisplay;
				}
				if (typeof parsed.listShortcuts === 'boolean') this.listShortcuts = parsed.listShortcuts;
			}
		} catch {
			// storage unavailable: use defaults
		}
		this.applyTheme();
		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		mq.addEventListener('change', () => {
			if (this.theme === 'system') this.applyTheme();
		});
	}

	applyTheme(): void {
		const bridge = themeBridge();
		const resolved = bridge ? bridge.resolve(this.theme) : systemDark() ? 'dark' : 'light';
		this.resolved = resolved;
		if (bridge) {
			bridge.apply(this.theme);
		} else if (typeof document !== 'undefined') {
			document.documentElement.setAttribute('data-theme', resolved);
		}
	}

	setTheme(pref: ThemePref): void {
		this.theme = pref;
		try {
			localStorage.setItem(THEME_KEY, pref);
		} catch {
			// ignore storage errors
		}
		this.applyTheme();
	}

	setTimestampDisplay(value: TimestampDisplay): void {
		this.timestampDisplay = value;
		this.persist();
	}

	setListShortcuts(value: boolean): void {
		this.listShortcuts = value;
		this.persist();
	}

	private persist(): void {
		try {
			localStorage.setItem(
				PREFS_KEY,
				JSON.stringify({
					timestampDisplay: this.timestampDisplay,
					listShortcuts: this.listShortcuts
				} satisfies StoredPrefs)
			);
		} catch {
			// ignore storage errors
		}
	}
}

export const prefs = new PrefsStore();
