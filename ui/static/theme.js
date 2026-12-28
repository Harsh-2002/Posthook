(function () {
	var KEY = 'posthook:theme';
	var root = document.documentElement;
	var pref = 'system';
	try {
		var saved = localStorage.getItem(KEY);
		if (saved === 'light' || saved === 'dark' || saved === 'system') pref = saved;
	} catch (e) {}
	var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
	function resolve(p) {
		if (p === 'light' || p === 'dark') return p;
		return mq && mq.matches ? 'dark' : 'light';
	}
	function apply(p) {
		var theme = resolve(p);
		root.setAttribute('data-theme', theme);
		var meta = document.querySelector('meta[name="theme-color"]');
		if (meta) meta.setAttribute('content', theme === 'dark' ? '#0C1012' : '#F1F0EA');
	}
	apply(pref);
	window.__posthookTheme = { pref: pref, apply: apply, resolve: resolve };
})();
