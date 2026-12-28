<script lang="ts">
	import { formatAbsolute, formatClock, formatNumber } from '../format.ts';
	import { prefs } from '../stores/prefs.svelte.ts';
	import type { SeriesPoint } from '../types.ts';

	interface Props {
		series: SeriesPoint[];
	}
	let { series }: Props = $props();
	let showTable = $state(false);

	let total = $derived(series.reduce((sum, p) => sum + p.received, 0));
	let max = $derived(Math.max(1, ...series.map((p) => p.received)));
	let peak = $derived(
		series.reduce((best, p) => (p.received > best.received ? p : best), series[0])
	);
	let summary = $derived(
		total === 0
			? 'No events received in the last 24 hours.'
			: `${formatNumber(total)} ${total === 1 ? 'event' : 'events'} received in the last 24 hours. Peak hour ${formatClock(peak.hour_start_ms, prefs.timestampDisplay).slice(0, 5)} with ${formatNumber(peak.received)}.`
	);

	function barHeight(value: number): string {
		if (value <= 0) return '0%';
		return `${Math.max(3, (value / max) * 100)}%`;
	}

	function hourLabel(ms: number): string {
		return formatClock(ms, prefs.timestampDisplay).slice(0, 5);
	}
	let tickIndices = $derived.by(() => {
		const n = series.length;
		const ticks: number[] = [];
		for (let i = 0; i < n; i += 4) ticks.push(i);
		const last = n - 1;
		if (last >= 0 && ticks[ticks.length - 1] !== last) {
			if (ticks.length > 1 && last - ticks[ticks.length - 1] < 4) ticks.pop();
			ticks.push(last);
		}
		return new Set(ticks);
	});
</script>

<section class="panel chart-panel" aria-labelledby="received-chart-title">
	<header class="panel-head">
		<h2 id="received-chart-title">Events received · last 24 h</h2>
		<button
			type="button"
			class="btn btn-ghost btn-sm"
			aria-pressed={showTable}
			onclick={() => (showTable = !showTable)}
		>
			{showTable ? 'Show as chart' : 'Show as table'}
		</button>
	</header>
	<div class="panel-body stack-sm">
		<p class="small muted">{summary}</p>
		{#if total === 0}
			<p class="chart-empty small muted">No events in the last 24 hours.</p>
		{:else if showTable}
			<div class="table-wrap">
				<table class="data">
					<caption class="sr-only">Events received per hour, last 24 hours</caption>
					<thead>
						<tr>
							<th scope="col">Hour start</th>
							<th scope="col">Received</th>
						</tr>
					</thead>
					<tbody>
						{#each series as p (p.hour_start_ms)}
							<tr>
								<td class="mono num">
									{formatAbsolute(p.hour_start_ms, prefs.timestampDisplay).slice(0, 16)}
								</td>
								<td class="mono num">{formatNumber(p.received)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<div class="bars" role="img" aria-label={summary}>
				{#each series as p, i (p.hour_start_ms)}
					<div class="bar-col" aria-hidden="true">
						<div class="bar-track">
							<div class="bar bar-received" style="height: {barHeight(p.received)}"></div>
						</div>
						<span class="bar-tick mono">
							{#if tickIndices.has(i)}{hourLabel(p.hour_start_ms)}{/if}
						</span>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</section>

<style>
	.chart-empty {
		padding: var(--space-4) 0;
		text-align: center;
	}

	.bars {
		display: flex;
		align-items: stretch;
		gap: 2px;
		height: 150px;
		padding-top: var(--space-2);
		border-bottom: 1px solid var(--chart-axis);
	}

	.bar-col {
		flex: 1 1 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		position: relative;
	}

	.bar-track {
		flex: 1 1 auto;
		display: flex;
		align-items: flex-end;
		padding: 0 1px;
	}

	.bar {
		width: 100%;
		border-radius: 2px 2px 0 0;
		min-height: 1px;
	}

	.bar-received {
		background: var(--chart-received);
	}

	.bar-col:last-child .bar-tick {
		left: auto;
		right: 0;
	}

	.bar-tick {
		position: absolute;
		top: 100%;
		left: 0;
		margin-top: 4px;
		font-size: 10px;
		line-height: 1;
		color: var(--chart-label);
		white-space: nowrap;
	}

	.bars {
		margin-bottom: 18px;
	}

	@media (forced-colors: active) {
		.bar-received {
			background: CanvasText;
		}
	}
</style>
