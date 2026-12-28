<script lang="ts">
	import { api, errorMessage } from '../api/client.ts';
	import type { ConditionField, Filter, FilterPreview } from '../types.ts';
	import {
		FIELDS,
		FIELD_LABELS,
		OPS,
		OP_LABELS,
		emptyCondition,
		needsName,
		needsValue,
		normalizeFilter,
		validateFilter
	} from '../validation.ts';
	import Icon from './Icon.svelte';
	import MethodBadge from './MethodBadge.svelte';
	import TimeText from './TimeText.svelte';

	interface Props {
		endpointId: string;
		filter?: Filter;
		showErrors?: boolean;
	}
	let {
		endpointId,
		filter = $bindable<Filter>({ match: 'all', conditions: [] }),
		showErrors = false
	}: Props = $props();

	const uid = $props.id();
	let preview = $state<FilterPreview | null>(null);
	let previewTotal = $derived(preview ? preview.matched + preview.unmatched : 0);
	let previewError = $state<string | null>(null);
	let previewLoading = $state(false);
	let previewTick = $state(0);
	let seq = 0;

	let errors = $derived(validateFilter(filter));
	let normalized = $derived(JSON.stringify(normalizeFilter(filter)));

	let namePlaceholder = $derived((field: ConditionField) => {
		if (field === 'header') return 'X-GitHub-Event';
		if (field === 'query') return 'source';
		return 'pull_request.action';
	});
	let nameLabel = $derived((field: ConditionField) => {
		if (field === 'header') return 'Header name';
		if (field === 'query') return 'Query parameter';
		return 'JSON body field';
	});
	let valuePlaceholder = $derived((field: ConditionField, op: string) => {
		if (field === 'method') return 'POST';
		if (field === 'path') return op === 'starts_with' ? '/stripe/' : '/stripe/webhook';
		if (field === 'body') return 'opened';
		return 'value';
	});

	$effect(() => {
		const endpoint = endpointId;
		const raw = normalized;
		const tick = previewTick;
		void endpoint;
		void raw;
		void tick;
		if (errors.length > 0) {
			preview = null;
			previewError = null;
			previewLoading = false;
			return;
		}
		const mySeq = ++seq;
		previewLoading = true;
		previewError = null;
		const timer = setTimeout(() => {
			void (async () => {
				try {
					const result = await api.routes.previewFilter(endpoint, normalizeFilter(filter), 3);
					if (mySeq !== seq) return;
					preview = result;
				} catch (err) {
					if (mySeq !== seq) return;
					previewError = errorMessage(err);
				} finally {
					if (mySeq === seq) previewLoading = false;
				}
			})();
		}, 400);
		return () => clearTimeout(timer);
	});

	function updateCondition(index: number, patch: Partial<Filter['conditions'][number]>) {
		const next = filter.conditions.map((c, i) => (i === index ? { ...c, ...patch } : c));
		filter = { ...filter, conditions: next };
	}

	function onFieldChange(index: number, field: ConditionField) {
		const current = filter.conditions[index];
		const keepValue = needsValue(current.op) ? current.value : undefined;
		updateCondition(index, { field, value: keepValue, name: undefined });
	}

	function onOpChange(index: number, op: Filter['conditions'][number]['op']) {
		updateCondition(index, {
			op,
			value: needsValue(op) ? filter.conditions[index].value : undefined
		});
	}

	function addCondition() {
		filter = { ...filter, conditions: [...filter.conditions, emptyCondition()] };
	}

	function removeCondition(index: number) {
		filter = { ...filter, conditions: filter.conditions.filter((_, i) => i !== index) };
	}

	function controlColumns(cond: Filter['conditions'][number]): number {
		return 2 + (needsName(cond.field) ? 1 : 0) + (needsValue(cond.op) ? 1 : 0);
	}

	function conditionId(index: number, suffix: string): string {
		return `${uid}-c${index}-${suffix}`;
	}
</script>

<div class="filter-builder stack">
	<fieldset class="field">
		<legend class="field-label">Which events?</legend>
		{#if filter.conditions.length > 1}
			<div class="row match-row">
				<label class="check-row">
					<input
						type="radio"
						name="{uid}-match"
						value="all"
						checked={filter.match === 'all'}
						onchange={() => (filter = { ...filter, match: 'all' })}
					/>
					<span>Match all conditions</span>
				</label>
				<label class="check-row">
					<input
						type="radio"
						name="{uid}-match"
						value="any"
						checked={filter.match === 'any'}
						onchange={() => (filter = { ...filter, match: 'any' })}
					/>
					<span>Match any condition</span>
				</label>
			</div>
		{/if}

		{#if filter.conditions.length === 0}
			<p class="field-hint">With no conditions, every event matches.</p>
		{:else}
			<ol class="cond-list">
				{#each filter.conditions as cond, i (i)}
					<li class="cond-row">
						<div class="cond-fields">
							<div class="cond-controls" style="--cond-cols: {controlColumns(cond)}">
								<div class="field">
									<label class="sr-only" for={conditionId(i, 'field')}>
										Condition {i + 1} field
									</label>
									<select
										id={conditionId(i, 'field')}
										class="select"
										value={cond.field}
										onchange={(e) => onFieldChange(i, e.currentTarget.value as ConditionField)}
									>
										{#each FIELDS as f (f)}
											<option value={f}>{FIELD_LABELS[f]}</option>
										{/each}
									</select>
								</div>
								{#if needsName(cond.field)}
									<div class="field">
										<label class="sr-only" for={conditionId(i, 'name')}>
											{nameLabel(cond.field)}
										</label>
										<input
											id={conditionId(i, 'name')}
											class="input input-mono"
											placeholder={namePlaceholder(cond.field)}
											spellcheck="false"
											autocomplete="off"
											value={cond.name ?? ''}
											aria-invalid={showErrors && !(cond.name ?? '').trim() ? 'true' : undefined}
											oninput={(e) => updateCondition(i, { name: e.currentTarget.value })}
										/>
									</div>
								{/if}
								<div class="field">
									<label class="sr-only" for={conditionId(i, 'op')}>
										Condition {i + 1} operator
									</label>
									<select
										id={conditionId(i, 'op')}
										class="select"
										value={cond.op}
										onchange={(e) =>
											onOpChange(i, e.currentTarget.value as Filter['conditions'][number]['op'])}
									>
										{#each OPS as op (op)}
											<option value={op}>{OP_LABELS[op]}</option>
										{/each}
									</select>
								</div>
								{#if needsValue(cond.op)}
									<div class="field">
										<label class="sr-only" for={conditionId(i, 'value')}>
											Condition {i + 1} value
										</label>
										<input
											id={conditionId(i, 'value')}
											class="input input-mono"
											placeholder={valuePlaceholder(cond.field, cond.op)}
											spellcheck="false"
											autocomplete="off"
											value={cond.value ?? ''}
											aria-invalid={showErrors && !(cond.value ?? '').length ? 'true' : undefined}
											oninput={(e) => updateCondition(i, { value: e.currentTarget.value })}
										/>
									</div>
								{/if}
							</div>
							<button
								type="button"
								class="btn btn-ghost btn-icon cond-remove"
								aria-label="Remove condition {i + 1}"
								onclick={() => removeCondition(i)}
							>
								<Icon name="trash" size={16} />
							</button>
						</div>
					</li>
				{/each}
			</ol>
		{/if}

		<div>
			<button type="button" class="btn btn-secondary btn-sm" onclick={addCondition}>
				<Icon name="plus" size={16} /> Add condition
			</button>
		</div>
		<p class="field-hint">
			With no conditions, every event matches. Body fields use dot paths like
			<code>pull_request.action</code>.
		</p>
		{#if showErrors && errors.length > 0}
			<ul class="cond-errors" role="alert">
				{#each errors as err, i (i)}
					<li class="field-error">
						<Icon name="alert-circle" size={16} />
						<span>{err}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</fieldset>

	<div class="preview-box" aria-live="polite">
		<div class="spread">
			<p class="eyebrow">Test filter</p>
			{#if errors.length === 0}
				<button
					type="button"
					class="btn btn-ghost btn-sm"
					onclick={() => previewTick++}
					aria-label="Test filter against recent events"
				>
					<Icon name="refresh" size={16} /> Test
				</button>
			{/if}
		</div>
		{#if errors.length > 0}
			<p class="field-hint">Finish the condition above to test the filter.</p>
		{:else if previewLoading && !preview}
			<p class="field-hint">Testing filter…</p>
		{:else if previewError}
			<p class="field-error" role="alert">
				<Icon name="alert-circle" size={16} />
				<span>Couldn't test the filter. {previewError}</span>
				<button type="button" class="btn-link" onclick={() => previewTick++}>Try again</button>
			</p>
		{:else if preview}
			{#if previewTotal === 0}
				<p class="field-hint">No events yet to test against.</p>
			{:else if preview.matched === 0}
				<p class="field-hint">Matches none of the last {previewTotal} events.</p>
			{:else}
				<p class="preview-count">
					Matches <strong>{preview.matched}</strong> of the last {previewTotal} events.
				</p>
				{#if preview.samples.length > 0}
					<ul class="samples">
						{#each preview.samples as sample (sample.id)}
							<li class="sample-row">
								<MethodBadge method={sample.method} />
								<a class="mono break grow" href="/events/{sample.id}">{sample.path || '/'}</a>
								<TimeText ms={sample.received_at_ms} class="muted small" />
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		{/if}
	</div>
</div>

<style>
	.match-row {
		gap: var(--space-4);
		margin-bottom: var(--space-1);
	}

	.cond-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.cond-row {
		padding: var(--space-2);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-control);
		background: var(--color-surface);
	}

	.cond-fields {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-2);
		align-items: start;
	}

	.cond-controls {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		align-items: center;
		min-width: 0;
	}

	.cond-controls > .field {
		min-width: 0;
	}

	@media (min-width: 640px) {
		.cond-controls {
			grid-template-columns: repeat(var(--cond-cols, 2), minmax(0, 1fr));
		}
	}

	.cond-remove {
		justify-self: end;
		color: var(--color-ink-soft);
	}

	.cond-errors {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.field-error :global(svg) {
		flex: 0 0 auto;
		margin-top: var(--space-half);
	}

	.field-error span {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.preview-box {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-4);
		background: var(--color-sunken);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-surface);
	}

	.preview-count {
		font-size: var(--text-sm);
	}

	.samples {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.sample-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-mono-sm);
		min-width: 0;
	}

	.sample-row a {
		color: var(--color-ink);
		text-decoration: none;
	}

	.sample-row a:hover {
		color: var(--color-accent);
		text-decoration: underline;
	}
</style>
