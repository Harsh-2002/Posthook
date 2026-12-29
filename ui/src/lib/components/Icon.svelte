<script lang="ts" module>
	type Shape = Record<string, string | number> & { tag: string };

	function p(d: string): Shape {
		return { tag: 'path', d };
	}
	function c(
		cx: number,
		cy: number,
		r: number,
		extra: Record<string, string | number> = {}
	): Shape {
		return { tag: 'circle', cx, cy, r, ...extra };
	}
	function r(x: number, y: number, width: number, height: number, rx: number): Shape {
		return { tag: 'rect', x, y, width, height, rx };
	}
	const dotFill = { fill: 'currentColor', stroke: 'none' };

	const ICONS: Record<string, Shape[]> = {
		overview: [p('M3 12h4l3-8 4 16 3-8h4')],
		endpoints: [
			p('M3 13l2.5-8h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z'),
			p('M3 13h5l1.5 3h5l1.5-3h5')
		],
		routes: [
			c(6, 5, 2),
			c(18, 5, 2),
			c(12, 19, 2),
			p('M6 7v3a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7'),
			p('M12 12v5')
		],
		destinations: [p('M21 3 10 14'), p('M21 3l-7 18-4-7-7-4z')],
		deliveries: [p('M3 6h11v10H3z'), p('M14 9h4l3 3v4h-7z'), c(7, 18, 1.75), c(17.5, 18, 1.75)],
		'dead-letters': [p('M12 3 2.5 20h19z'), p('M12 9.5v4.5'), c(12, 17, 0.7, dotFill)],
		'api-keys': [c(8, 15, 4), p('M11 12l9-9'), p('M17 6l3 3'), p('M14 9l2 2')],
		settings: [p('M4 7h10M18 7h2M4 17h2M10 17h10'), c(16, 7, 2), c(8, 17, 2)],
		plus: [p('M12 5v14M5 12h14')],
		search: [c(11, 11, 7), p('M20 20l-3.5-3.5')],
		copy: [r(9, 9, 11, 11, 2), p('M5 15V6a2 2 0 0 1 2-2h9')],
		check: [p('M5 12.5l4.5 4.5L19 7.5')],
		trash: [p('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5')],
		pause: [p('M8 5v14M16 5v14')],
		play: [p('M7 4.5v15l12-7.5z')],
		refresh: [p('M20 12a8 8 0 1 1-2.34-5.66'), p('M20 4v5h-5')],
		rotate: [p('M20 12a8 8 0 1 1-2.34-5.66'), p('M20 4v5h-5')],
		close: [p('M6 6l12 12M18 6 6 18')],
		'chevron-right': [p('M9 5l7 7-7 7')],
		'chevron-down': [p('M5 9l7 7 7-7')],
		'chevron-left': [p('M15 5l-7 7 7 7')],
		'chevron-up': [p('M5 15l7-7 7 7')],
		external: [p('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5')],
		download: [p('M12 4v11M7 11l5 5 5-5M4 20h16')],
		upload: [p('M12 16V5M7 9l5-5 5 5M4 20h16')],
		code: [p('M8 6l-5 6 5 6M16 6l5 6-5 6')],
		filter: [p('M4 5h16l-6 7v6l-4 2v-8z')],
		clock: [c(12, 12, 8.5), p('M12 7.5V12l3 2')],
		menu: [p('M4 7h16M4 12h16M4 17h16')],
		more: [c(5, 12, 1.4, dotFill), c(12, 12, 1.4, dotFill), c(19, 12, 1.4, dotFill)],
		logout: [p('M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H9')],
		sun: [
			c(12, 12, 4),
			p(
				'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4'
			)
		],
		moon: [p('M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z')],
		monitor: [r(3, 4, 18, 12, 2), p('M8 20h8M12 16v4')],
		command: [p('M9 6V5a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v14a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z')],
		shield: [p('M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z'), p('M9 12l2 2 4-4')],
		'shield-alert': [
			p('M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z'),
			p('M12 8v4'),
			c(12, 15.2, 0.7, dotFill)
		],
		'shield-off': [p('M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z'), p('M5 4l14 16')],
		edit: [p('M4 20h4l11-11-4-4L4 16z'), p('M13.5 6.5l4 4')],
		eye: [p('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'), c(12, 12, 3)],
		'eye-off': [
			p(
				'M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 4M6.3 6.8C3.6 8.6 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 4-.9'
			),
			p('M9.9 9.9a3 3 0 0 0 4.2 4.2')
		],
		info: [c(12, 12, 9), p('M12 11v5'), c(12, 7.8, 0.7, dotFill)],
		help: [
			c(12, 12, 9),
			p('M9.5 9.2a2.6 2.6 0 1 1 3.6 2.5c-.8.4-1.1.9-1.1 1.8'),
			c(12, 16.8, 0.7, dotFill)
		],
		'wifi-off': [
			p('M3 3l18 18M8.5 14.5a5 5 0 0 1 7 0M5.5 11.5a9 9 0 0 1 3.5-2M15.5 9.8a9 9 0 0 1 3 1.7'),
			c(12, 18.5, 0.8, dotFill)
		],
		terminal: [r(4, 6, 16, 12, 1), p('M8 10l2.5 2L8 14M13 14h3')],
		'arrow-left': [p('M19 12H5M11 6l-6 6 6 6')],
		'arrow-right': [p('M5 12h14M13 6l6 6-6 6')],
		'arrow-up': [p('M12 19V5M6 11l6-6 6 6')],
		lock: [r(5, 11, 14, 9, 2), p('M8 11V8a4 4 0 0 1 8 0v3')],
		link: [
			p('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5'),
			p('M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5')
		],
		'check-circle': [c(12, 12, 9), p('M8 12.5l2.8 2.8L16.5 9.5')],
		'x-circle': [c(12, 12, 9), p('M9 9l6 6M15 9l-6 6')],
		'alert-circle': [c(12, 12, 9), p('M12 7.5V13'), c(12, 16.3, 0.7, dotFill)],
		layers: [p('M12 3l9 5-9 5-9-5z'), p('M3 13l9 5 9-5')],
		save: [p('M5 4h11l3 3v13H5z'), p('M8 4v5h7V4M8 20v-6h8v6')],
		alert: [p('M12 3.5 2.75 20h18.5z'), p('M12 9.5v4.5'), c(12, 17, 0.7, dotFill)],
		inbox: [p('M4 5h16v14H4z'), p('M4 14h4.5l1.5 3h4l1.5-3H20')],
		send: [p('M21 3 10.5 13.5'), p('M21 3l-6.5 18-4-7.5L3 9.5z')]
	};

	export function iconNames(): string[] {
		return Object.keys(ICONS);
	}
</script>

<script lang="ts">
	interface Props {
		name: string;
		size?: number;
		class?: string;
		strokeWidth?: number;
	}
	let { name, size = 18, class: className = '', strokeWidth = 1.75 }: Props = $props();
	let shapes = $derived(ICONS[name] ?? ICONS.info);
	let renderShapes = $derived(
		shapes.map((shape) => {
			const { tag, ...attrs } = shape;
			return { tag, attrs };
		})
	);
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	viewBox="0 0 24 24"
	width={size}
	height={size}
	fill="none"
	stroke="currentColor"
	stroke-width={strokeWidth}
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
	class={className}
>
	{#each renderShapes as shape, i (i)}
		<svelte:element this={shape.tag} {...shape.attrs} />
	{/each}
</svg>
