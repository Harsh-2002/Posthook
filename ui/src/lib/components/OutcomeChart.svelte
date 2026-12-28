<script lang="ts">
	import { formatAbsolute, formatClock, formatNumber } from '../format.ts';
	import { prefs } from '../stores/prefs.svelte.ts';
	import type { SeriesPoint } from '../types.ts';

	interface Props {
		series: SeriesPoint[];
	}
	let { series }: Props = $props();
	let showTable = $state(false);

	let totalDelivered = $derived(series.reduce((sum, p) => sum + p.delivered, 0));
	let totalDead = $derived(series.reduce((sum, p) => sum + p.dead, 0));
	let max = $derived(Math.max(1, ...series.map((p) => p.delivered + p.dead)));
	let summary = $derived(
		totalDelivered + totalDead === 0
			? 'No delivery outcomes in the last 24 hours.'
			: `${formatNumber(totalDelivered)} delivered, ${formatNumber(totalDead)} dead in the last 24 hours.`
	);

	function pct(value: number): string {
		if (value <= 0) return '0%';
		return `${(value / max) * 100}%`;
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

<section class="panel chart-panel" aria-labelledby="outcome-chart-title">
	<header class="panel-head">
		<h2 id="outcome-chart-title">Delivery outcomes · last 24 h</h2>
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
		<div class="legend" aria-hidden="true">
			<span class="legend-item"><span class="swatch swatch-delivered"></span> Delivered</span>
			<span class="legend-item"><span class="swatch swatch-dead"></span> Dead</span>
		</div>
		{#if totalDelivered + totalDead === 0}
			<p class="chart-empty small muted">No deliveries finished in the last 24 hours.</p>
		{:else if showTable}
			<div class="table-wrap">
				<table class="data">
					<caption class="sr-only">Delivery outcomes per hour, last 24 hours</caption>
					<thead>
						<tr>
							<th scope="col">Hour start</th>
							<th scope="col">Delivered</th>
							<th scope="col">Dead</th>
						</tr>
					</thead>
					<tbody>
						{#each series as p (p.hour_start_ms)}
							<tr>
								<td class="mono num">
									{formatAbsolute(p.hour_start_ms, prefs.timestampDisplay).slice(0, 16)}
								</td>
								<td class="mono num">{formatNumber(p.delivered)}</td>
								<td class="mono num">{formatNumber(p.dead)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<div class="bars" role="img" aria-label={summary}>
				{#each series as p, i (p.hour_start_ms)}
					{@const d = p.delivered + p.dead}
					<div class="bar-col" aria-hidden="true">
						<div class="bar-track">
							<div class="bar-stack" style="height: {pct(d)}">
								{#if p.dead > 0}<div class="seg-dead" style="flex: {p.dead}"></div>{/if}
								{#if p.delivered > 0}<div
										class="seg-delivered"
										style="flex: {p.delivered}"
									></div>{/if}
							</div>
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
	.legend {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		font-size: var(--text-xs);
		color: var(--color-ink-soft);
	}

	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.swatch {
		width: 10px;
		height: 10px;
		border-radius: 2px;
		display: inline-block;
	}

	.swatch-delivered {
		background: var(--chart-delivered);
	}

	.swatch-dead {
		background: var(--chart-dead);
	}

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
		margin-bottom: 18px;
		border-bottom: 1px solid var(--chart-axis);
	}

	.bar-col {
		flex: 1 1 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		position: relative;
	}

	.bar-track {
		flex: 1 1 auto;
		display: flex;
		align-items: flex-end;
		padding: 0 1px;
	}

	.bar-stack {
		width: 100%;
		display: flex;
		flex-direction: column;
		min-height: 1px;
		border-radius: 2px 2px 0 0;
		overflow: hidden;
	}

	.seg-delivered {
		background: var(--chart-delivered);
		min-height: 1px;
	}

	.seg-dead {
		background: var(--chart-dead);
		min-height: 2px;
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

	@media (forced-colors: active) {
		.seg-delivered {
			background: CanvasText;
		}

		.seg-dead {
			forced-color-adjust: none;
			background: repeating-linear-gradient(45deg, CanvasText 0 2px, Canvas 2px 6px);
		}
	}
</style>
