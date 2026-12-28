declare global {
	namespace App {
		// interface Error {}
	}

	interface Window {
		__posthookTheme?: {
			pref: 'system' | 'light' | 'dark';
			apply: (pref: 'system' | 'light' | 'dark') => void;
			resolve: (pref: 'system' | 'light' | 'dark') => 'light' | 'dark';
		};
	}
}

export {};
