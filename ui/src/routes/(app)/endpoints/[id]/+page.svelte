<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, ApiError, errorMessage } from '#lib/api/client.ts';
	import { formatNumber, hostOf, pluralize, presetLabel } from '#lib/format.ts';
	import { toasts } from '#lib/stores/toasts.svelte.ts';
	import type {
		Destination,
		Endpoint,
		Filter,
		Route,
		RouteTransform,
		Settings,
		VerificationPreset
	} from '#lib/types.ts';
	import { validateFilter, validateInt, validateSlug } from '#lib/validation.ts';
	import Alert from '#lib/components/Alert.svelte';
	import Button from '#lib/components/Button.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import Dialog from '#lib/components/Dialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import EventsPanel from '#lib/components/EventsPanel.svelte';
	import Field from '#lib/components/Field.svelte';
	import FilterBuilder from '#lib/components/FilterBuilder.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Input from '#lib/components/Input.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SecretDialog from '#lib/components/SecretDialog.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import TimeText from '#lib/components/TimeText.svelte';
	import { setTitle } from '#lib/title.ts';
	import UrlText from '#lib/components/UrlText.svelte';

	let id = $derived(page.params.id ?? '');
	let tab = $derived(page.url.searchParams.get('tab') === 'routes' ? 'routes' : 'events');

	let endpoint = $state.raw<Endpoint | null>(null);
	let settings = $state.raw<Settings | null>(null);
	let routes = $state.raw<Route[]>([]);
	let destinations = $state.raw<Destination[]>([]);
	let loading = $state(true);
	let error = $state<ApiError | string | null>(null);
	let notFound = $state(false);
	let reloadTick = $state(0);
	let mounted = true;

	// Pause / resume + test event
	let pauseBusy = $state(false);
	let actionError = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let testBusy = $state(false);

	// Edit dialog
	let editOpen = $state(false);
	let editName = $state('');
	let editSlug = $state('');
	let editPreset = $state<VerificationPreset>('posthook');
	let editReject = $state(false);
	let editTolerance = $state('300');
	let editErrors = $state<{ name?: string; slug?: string; tolerance?: string }>({});
	let editError = $state<string | null>(null);
	let editBusy = $state(false);

	// Secret rotation / delete
	let rotateOpen = $state(false);
	let rotateBusy = $state(false);
	let rotateError = $state<string | null>(null);
	let deleteOpen = $state(false);
	let deleteBusy = $state(false);
	let deleteError = $state<string | null>(null);
	let rotateUrlOpen = $state(false);
	let rotateUrlBusy = $state(false);
	let rotateUrlError = $state<string | null>(null);
	let secretDialogOpen = $state(false);
	let revealedSecret = $state('');
	let secretTitle = $state('New signing secret');

	// Route editor state
	let editingRouteId = $state<string | null>(null);
	let creatingRoute = $state(false);
	let routeName = $state('');
	let routeEnabled = $state(true);
	let routeFilter = $state<Filter>({ match: 'all', conditions: [] });
	let routeTransform = $state<RouteTransform>('original');
	let routeDestIds = $state<Record<string, boolean>>({});
	let routeErrors = $state<string[]>([]);
	let routeShowErrors = $state(false);
	let routeError = $state<string | null>(null);
	let routeBusy = $state(false);
	let routeDeleteTarget = $state<Route | null>(null);
	let routeDeleteOpen = $state(false);
	let routeDeleteBusy = $state(false);
	let routeDeleteError = $state<string | null>(null);
	let routeToggleBusy = $state<string | null>(null);
	let routeBaseline = $state('');
	let routeDiscardOpen = $state(false);
	let pendingDiscardHref: string | null = null;
	let pendingDiscardAction: (() => void) | null = null;
	let allowNavigation = false;

	let loadedId: string | null = null;
	let endpointsTick = $state(0);

	async function load(first: boolean) {
		const myId = id;
		if (first) {
			loading = true;
			error = null;
			notFound = false;
		}
		try {
			const epRes = await api.endpoints.get(myId);
			if (!mounted || myId !== id) return;
			endpoint = epRes.endpoint;
			error = null;
			notFound = false;
			setTitle(epRes.endpoint.name);
		} catch (err) {
			if (!mounted || myId !== id) return;
			const apiErr =
				err instanceof ApiError ? err : new ApiError('unknown', errorMessage(err), 500);
			if (apiErr.status === 404) notFound = true;
			else error = apiErr;
			loading = false;
			return;
		}
		try {
			const [setRes, routesRes, dstRes] = await Promise.all([
				api.settings.get(),
				api.routes.list(myId),
				api.destinations.list()
			]);
			if (!mounted || myId !== id) return;
			settings = setRes;
			routes = routesRes.data;
			destinations = dstRes.data;
			loadedId = myId;
		} catch (err) {
			if (!mounted || myId !== id) return;
			if (first) error = errorMessage(err);
		} finally {
			if (mounted && myId === id) loading = false;
		}
	}

	$effect(() => {
		mounted = true;
		const myId = id;
		const tick = reloadTick;
		const epTick = endpointsTick;
		void myId;
		void tick;
		void epTick;
		const first = loadedId !== myId;
		if (first) {
			endpoint = null;
			routes = [];
			destinations = [];
			statusMessage = null;
			actionError = null;
			editOpen = false;
			resetRouteForm();
		}
		void load(first);
		return () => {
			mounted = false;
		};
	});

	function refreshAll() {
		endpointsTick++;
	}

	let enabledRouteCount = $derived(routes.filter((r) => r.enabled).length);

	function openEdit() {
		if (!endpoint) return;
		editName = endpoint.name;
		editSlug = endpoint.slug;
		editPreset = endpoint.verification_preset;
		editReject = endpoint.reject_invalid;
		editTolerance = String(endpoint.replay_tolerance_s);
		editErrors = {};
		editError = null;
		editOpen = true;
	}

	function openDelete() {
		deleteError = null;
		deleteOpen = true;
	}

	async function saveEdit() {
		if (!endpoint || editBusy) return;
		const errs: typeof editErrors = {};
		if (!editName.trim()) errs.name = 'Enter a name for the endpoint.';
		const slugError = validateSlug(editSlug);
		if (slugError) errs.slug = slugError;
		errs.tolerance = validateInt(editTolerance, 0, 86400, 'Replay tolerance') ?? undefined;
		editErrors = errs;
		if (errs.name || errs.slug || errs.tolerance) {
			document
				.getElementById(errs.name ? 'edit-name' : errs.slug ? 'edit-slug' : 'edit-tolerance')
				?.focus();
			return;
		}
		editBusy = true;
		editError = null;
		try {
			const res = await api.endpoints.update(endpoint.id, {
				name: editName.trim(),
				slug: editSlug.trim(),
				verification_preset: editPreset,
				reject_invalid: editReject,
				replay_tolerance_s: Number(editTolerance)
			});
			endpoint = res.endpoint;
			setTitle(res.endpoint.name);
			editOpen = false;
			statusMessage = 'Endpoint saved.';
			refreshAll();
		} catch (err) {
			if (err instanceof ApiError && (err.code === 'invalid_slug' || err.code === 'slug_taken')) {
				editErrors = { ...editErrors, slug: errorMessage(err) };
				document.getElementById('edit-slug')?.focus();
			} else {
				editError = errorMessage(err);
			}
		} finally {
			editBusy = false;
		}
	}

	async function togglePause() {
		if (!endpoint || pauseBusy) return;
		pauseBusy = true;
		actionError = null;
		try {
			const res = endpoint.paused
				? await api.endpoints.update(endpoint.id, { paused: false })
				: await api.endpoints.update(endpoint.id, { paused: true });
			endpoint = res.endpoint;
			statusMessage = res.endpoint.paused ? 'Endpoint paused.' : 'Endpoint resumed.';
		} catch (err) {
			actionError = errorMessage(err);
		} finally {
			pauseBusy = false;
		}
	}

	async function resumeEndpoint() {
		if (!endpoint || pauseBusy) return;
		pauseBusy = true;
		actionError = null;
		try {
			const res = await api.endpoints.update(endpoint.id, { paused: false });
			endpoint = res.endpoint;
			statusMessage = 'Endpoint resumed.';
		} catch (err) {
			actionError = errorMessage(err);
		} finally {
			pauseBusy = false;
		}
	}

	async function sendTest() {
		if (!endpoint || testBusy) return;
		testBusy = true;
		actionError = null;
		try {
			await api.endpoints.testEvent(endpoint.id);
			statusMessage = 'Test event sent.';
			refreshAll();
		} catch (err) {
			actionError = `Couldn't send the test event. ${errorMessage(err)}`;
		} finally {
			testBusy = false;
		}
	}

	let rotateCopy = $derived.by(() => {
		const grace = settings?.rotation_grace_minutes ?? 60;
		if (grace <= 0) {
			return {
				title: 'Rotate signing secret?',
				body: 'The current secret stops working immediately. Requests signed with it are rejected after rotation.',
				warning: "Copy this signing secret now. It won't be shown again."
			};
		}
		return {
			title: 'Rotate signing secret?',
			body: `The current secret keeps working for ${grace} ${grace === 1 ? 'minute' : 'minutes'} so senders can switch. After that, requests signed with it are rejected.`,
			warning: `Copy this signing secret now. It won't be shown again. The previous secret keeps working for ${grace} ${grace === 1 ? 'minute' : 'minutes'}.`
		};
	});

	function startRotate() {
		editOpen = false;
		rotateError = null;
		rotateOpen = true;
	}

	async function rotateSecret() {
		if (!endpoint || rotateBusy) return;
		rotateBusy = true;
		rotateError = null;
		try {
			const res = await api.endpoints.rotateSecret(endpoint.id);
			endpoint = res.endpoint;
			revealedSecret = res.secret;
			secretTitle = 'New signing secret';
			rotateOpen = false;
			secretDialogOpen = true;
		} catch (err) {
			rotateError = errorMessage(err);
		} finally {
			rotateBusy = false;
		}
	}

	async function rotateUrl() {
		if (!endpoint || rotateUrlBusy) return;
		rotateUrlBusy = true;
		rotateUrlError = null;
		try {
			const res = await api.endpoints.rotateUrl(endpoint.id);
			endpoint = res.endpoint;
			rotateUrlOpen = false;
			statusMessage = 'Ingress URL rotated. Update your senders.';
			refreshAll();
		} catch (err) {
			rotateUrlError = errorMessage(err);
		} finally {
			rotateUrlBusy = false;
		}
	}

	async function deleteEndpoint() {
		if (!endpoint || deleteBusy) return;
		deleteBusy = true;
		deleteError = null;
		try {
			await api.endpoints.remove(endpoint.id);
			deleteOpen = false;
			toasts.success(`Endpoint “${endpoint.name}” deleted.`);
			allowNavigation = true;
			try {
				await goto('/endpoints', { replace: true });
			} finally {
				allowNavigation = false;
			}
		} catch (err) {
			deleteError = errorMessage(err);
		} finally {
			deleteBusy = false;
		}
	}

	function closeSecretDialog() {
		secretDialogOpen = false;
		revealedSecret = '';
		toasts.success('Signing secret rotated.');
	}

	// ---------- Routes tab ----------
	function routeSnapshot(): string {
		const destIds = Object.keys(routeDestIds)
			.filter((did) => routeDestIds[did])
			.sort();
		return JSON.stringify({
			name: routeName,
			enabled: routeEnabled,
			filter: routeFilter,
			transform: routeTransform,
			destIds
		});
	}

	function resetRouteForm() {
		creatingRoute = false;
		editingRouteId = null;
		routeErrors = [];
		routeShowErrors = false;
		routeError = null;
		routeBaseline = '';
	}

	function openNewRoute() {
		resetRouteForm();
		creatingRoute = true;
		routeName = '';
		routeEnabled = true;
		routeFilter = { match: 'all', conditions: [] };
		routeTransform = 'original';
		routeDestIds = {};
		routeBaseline = routeSnapshot();
	}

	function openEditRoute(route: Route) {
		resetRouteForm();
		editingRouteId = route.id;
		routeName = route.name;
		routeEnabled = route.enabled;
		routeFilter = route.filter
			? { match: route.filter.match, conditions: route.filter.conditions.map((c) => ({ ...c })) }
			: { match: 'all', conditions: [] };
		routeTransform = route.transform;
		const picks: Record<string, boolean> = {};
		for (const did of route.destination_ids) picks[did] = true;
		routeDestIds = picks;
		routeBaseline = routeSnapshot();
	}

	function requestDiscardThen(action: () => void) {
		if (!routeDirty) {
			action();
			return;
		}
		pendingDiscardHref = null;
		pendingDiscardAction = action;
		routeDiscardOpen = true;
	}

	function requestOpenNewRoute() {
		requestDiscardThen(openNewRoute);
	}

	function requestEditRoute(route: Route) {
		requestDiscardThen(() => openEditRoute(route));
	}

	function requestCancelRoute() {
		requestDiscardThen(resetRouteForm);
	}

	async function confirmDiscardRoute() {
		const href = pendingDiscardHref;
		const action = pendingDiscardAction;
		pendingDiscardHref = null;
		pendingDiscardAction = null;
		routeDiscardOpen = false;
		resetRouteForm();
		if (action) {
			action();
			return;
		}
		if (href) {
			allowNavigation = true;
			try {
				await goto(href);
			} finally {
				allowNavigation = false;
			}
		}
	}

	function cancelDiscardRoute() {
		routeDiscardOpen = false;
		pendingDiscardHref = null;
		pendingDiscardAction = null;
	}

	async function saveRoute() {
		if (!endpoint || routeBusy) return;
		const errs: string[] = [];
		if (!routeName.trim()) errs.push('Enter a name for the route.');
		else if (routeName.trim().length > 60) errs.push('Route names can be at most 60 characters.');
		const filterErrs = validateFilter(routeFilter);
		errs.push(...filterErrs);
		const destIds = Object.keys(routeDestIds).filter((k) => routeDestIds[k]);
		if (routeEnabled && destIds.length === 0) {
			errs.push('Add at least one destination, or turn this route off.');
		}
		routeShowErrors = true;
		routeErrors = errs;
		if (errs.length > 0) return;
		routeBusy = true;
		routeError = null;
		const filterPayload: Filter | null =
			routeFilter.conditions.length === 0
				? null
				: {
						match: routeFilter.match,
						conditions: routeFilter.conditions.map((c) => {
							const out: Filter['conditions'][number] = { field: c.field, op: c.op };
							if (c.field === 'header' || c.field === 'query' || c.field === 'body') {
								out.name = (c.name ?? '').trim();
							}
							if (c.op !== 'exists' && c.op !== 'does_not_exist') out.value = c.value ?? '';
							return out;
						})
					};
		try {
			if (editingRouteId) {
				await api.routes.update(editingRouteId, {
					name: routeName.trim(),
					enabled: routeEnabled,
					filter: filterPayload,
					transform: routeTransform,
					destination_ids: destIds
				});
				statusMessage = 'Route saved.';
			} else {
				await api.routes.create({
					endpoint_id: endpoint.id,
					name: routeName.trim(),
					enabled: routeEnabled,
					filter: filterPayload,
					transform: routeTransform,
					destination_ids: destIds
				});
				statusMessage = 'Route created.';
			}
			resetRouteForm();
			endpointsTick++;
			await load(false);
		} catch (err) {
			routeError = errorMessage(err);
		} finally {
			routeBusy = false;
		}
	}

	async function toggleRouteEnabled(route: Route) {
		if (routeToggleBusy) return;
		routeToggleBusy = route.id;
		actionError = null;
		try {
			const res = await api.routes.update(route.id, { enabled: !route.enabled });
			routes = routes.map((r) => (r.id === route.id ? res.route : r));
			statusMessage = res.route.enabled
				? `Route “${res.route.name}” enabled.`
				: `Route “${res.route.name}” disabled.`;
		} catch (err) {
			actionError = errorMessage(err);
		} finally {
			routeToggleBusy = null;
		}
	}

	async function deleteRoute() {
		if (!routeDeleteTarget || routeDeleteBusy) return;
		routeDeleteBusy = true;
		routeDeleteError = null;
		try {
			await api.routes.remove(routeDeleteTarget.id);
			const name = routeDeleteTarget.name;
			routeDeleteOpen = false;
			routeDeleteTarget = null;
			statusMessage = `Route “${name}” deleted.`;
			if (editingRouteId) resetRouteForm();
			endpointsTick++;
			await load(false);
		} catch (err) {
			routeDeleteError = errorMessage(err);
		} finally {
			routeDeleteBusy = false;
		}
	}

	let editorOpen = $derived(creatingRoute || editingRouteId !== null);
	let editingRoute = $derived(routes.find((r) => r.id === editingRouteId) ?? null);
	let routeDirty = $derived(editorOpen && routeSnapshot() !== routeBaseline);

	beforeNavigate((navigation) => {
		if (!routeDirty || allowNavigation) return;
		const to = navigation.to?.url;
		if (!to) return;
		const current = new URL(window.location.href);
		if (to.pathname === current.pathname && to.search === current.search) return;
		navigation.cancel();
		pendingDiscardAction = null;
		pendingDiscardHref = to.pathname + to.search + to.hash;
		routeDiscardOpen = true;
	});

	$effect(() => {
		if (!routeDirty) return;
		const onBeforeUnload = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			event.returnValue = '';
		};
		window.addEventListener('beforeunload', onBeforeUnload);
		return () => window.removeEventListener('beforeunload', onBeforeUnload);
	});
</script>

{#if loading && !endpoint}
	<div class="page">
		<div class="stack" aria-busy="true">
			<p class="sr-only" role="status">Loading endpoint…</p>
			<Skeleton width="180px" height="14px" />
			<Skeleton width="320px" height="30px" />
			<Skeleton width="420px" height="20px" />
			<Skeleton width="100%" height="40px" />
			<Skeleton width="100%" height="260px" radius="8px" />
		</div>
	</div>
{:else if notFound}
	<div class="page">
		<div class="panel">
			<EmptyState icon="endpoints" title="Endpoint not found." centered>
				It may have been deleted.
				{#snippet actions()}
					<a class="btn btn-primary" href="/endpoints">Back to endpoints</a>
				{/snippet}
			</EmptyState>
		</div>
	</div>
{:else if error && !endpoint}
	<div class="page">
		<Alert tone="danger" title="Couldn't load this endpoint">
			{errorMessage(error)}
			{#snippet actions()}
				<Button variant="secondary" size="sm" onclick={() => reloadTick++}>Try again</Button>
			{/snippet}
		</Alert>
	</div>
{:else if endpoint}
	<div class="page">
		<div class="stack-sm">
			<PageHeader
				title={endpoint.name}
				crumbs={[{ label: 'Endpoints', href: '/endpoints' }, { label: endpoint.name }]}
			>
				{#snippet meta()}
					<div class="row">
						{#if endpoint?.paused}
							<span class="chip chip-warning"><Icon name="pause" size={13} /> Paused</span>
						{:else}
							<span class="chip chip-success"><Icon name="check-circle" size={13} /> Active</span>
						{/if}
						<span class="small muted">Created <TimeText ms={endpoint?.created_at_ms} /></span>
					</div>
				{/snippet}
				{#snippet actions()}
					<Button variant="secondary" busy={testBusy} busyLabel="Sending…" onclick={sendTest}>
						<Icon name="send" size={16} /> Send test event
					</Button>
					<Button variant="secondary" onclick={openEdit}>
						<Icon name="edit" size={16} /> Edit
					</Button>
					<Button variant="secondary" busy={pauseBusy} onclick={togglePause}>
						<Icon name={endpoint?.paused ? 'play' : 'pause'} size={16} />
						{endpoint?.paused ? 'Resume' : 'Pause'}
					</Button>
					<Button variant="quiet-danger" onclick={openDelete}>
						<Icon name="trash" size={16} /> Delete
					</Button>
				{/snippet}
			</PageHeader>

			<div class="stack-tight ingress-box">
				<span class="eyebrow">Ingress URL</span>
				<div class="url-row">
					<UrlText value={endpoint?.ingress_url ?? ''} />
					<span class="ingress-copy">
						<CopyButton value={endpoint?.ingress_url ?? ''} label="Copy ingress URL" />
					</span>
				</div>
				<div class="ingress-url-actions">
					<Button
						variant="secondary"
						size="sm"
						onclick={() => {
							rotateUrlError = null;
							rotateUrlOpen = true;
						}}
					>
						<Icon name="rotate" size={14} /> Rotate URL
					</Button>
					<span class="xs muted">The old URL stops working immediately.</span>
				</div>
			</div>
		</div>

		{#if actionError}
			<Alert tone="danger">{actionError}</Alert>
		{/if}
		{#if statusMessage}
			<Alert tone="success" role="status">{statusMessage}</Alert>
		{/if}
		{#if endpoint.paused}
			<Alert tone="warning" title="This endpoint is paused">
				Requests get a 503 and aren't stored while paused.
				{#snippet actions()}
					<Button variant="secondary" size="sm" busy={pauseBusy} onclick={resumeEndpoint}>
						Resume endpoint
					</Button>
				{/snippet}
			</Alert>
		{/if}

		<nav class="page-tabs" aria-label="Endpoint sections">
			<a
				class="page-tab"
				href="/endpoints/{endpoint.id}"
				aria-current={tab === 'events' ? 'page' : undefined}
			>
				Events
				<span class="tab-count">{formatNumber(endpoint.event_count)}</span>
			</a>
			<a
				class="page-tab"
				href="/endpoints/{endpoint.id}?tab=routes"
				aria-current={tab === 'routes' ? 'page' : undefined}
			>
				Routes
				<span class="tab-count">{routes.length || endpoint.route_count}</span>
			</a>
		</nav>

		{#if tab === 'events'}
			<EventsPanel {endpoint} onresume={resumeEndpoint} oncounts={() => refreshAll()} />
		{:else}
			<div class="routes-tab stack">
				{#if editorOpen}
					<div class="panel">
						<div class="panel-head">
							<h2>{editingRoute ? `Edit route: ${editingRoute.name}` : 'New route'}</h2>
							<Button variant="ghost" size="sm" onclick={requestCancelRoute}>Cancel</Button>
						</div>
						<div class="panel-body stack-lg">
							{#if routeError}
								<Alert tone="danger">{routeError}</Alert>
							{/if}
							{#if routeErrors.length > 0}
								<Alert tone="danger" title="Fix these before saving">
									<ul class="error-list">
										{#each routeErrors as err, i (i)}
											<li>{err}</li>
										{/each}
									</ul>
								</Alert>
							{/if}

							<div class="stack-lg">
								<section class="form-section">
									<div class="form-grid cols-2">
										<Input
											id="route-name"
											label="Name"
											placeholder="e.g. Forward pushes to staging"
											hint="Shown in deliveries and route lists. Up to 60 characters."
											bind:value={routeName}
											error={routeShowErrors && !routeName.trim()
												? 'Enter a name for the route.'
												: null}
											oninput={() => (routeErrors = [])}
										/>
										<fieldset class="field">
											<legend class="field-label">Status</legend>
											<label class="check-row">
												<input type="checkbox" bind:checked={routeEnabled} />
												<span class="check-text">
													<span>Route is enabled</span>
													<span class="check-hint">
														Disabled routes stay saved but don't create deliveries.
													</span>
												</span>
											</label>
										</fieldset>
									</div>
								</section>

								<section class="form-section">
									<div class="form-section-head">
										<h3 class="section-title">Which events?</h3>
									</div>
									<FilterBuilder
										endpointId={endpoint.id}
										bind:filter={routeFilter}
										showErrors={routeShowErrors}
									/>
								</section>

								<section class="form-section">
									<div class="form-section-head">
										<h3 class="section-title">What to send?</h3>
									</div>
									<fieldset class="field">
										<legend class="sr-only">Body transform</legend>
										<div class="transform-options">
											<label class="transform-card">
												<input
													type="radio"
													name="transform"
													value="original"
													checked={routeTransform === 'original'}
													onchange={() => (routeTransform = 'original')}
												/>
												<span class="check-text">
													<span class="strong">Original body</span>
													<span class="check-hint">
														Forwards the raw request body and its Content-Type.
													</span>
												</span>
											</label>
											<label class="transform-card">
												<input
													type="radio"
													name="transform"
													value="envelope"
													checked={routeTransform === 'envelope'}
													onchange={() => (routeTransform = 'envelope')}
												/>
												<span class="check-text">
													<span class="strong">JSON envelope</span>
													<span class="check-hint">
														Sends a JSON object with id, endpoint, received_at, method, path, and
														body.
													</span>
												</span>
											</label>
										</div>
									</fieldset>
									<p class="field-hint">
										Deliveries are always sent as POST and carry <code>X-Posthook-Event</code>,
										<code>X-Posthook-Delivery</code>, <code>X-Posthook-Timestamp</code>, and
										<code>X-Posthook-Signature</code> headers.
									</p>
								</section>

								<section class="form-section">
									<div class="form-section-head">
										<h3 class="section-title">Where to send it?</h3>
									</div>
									{#if destinations.length === 0}
										<Alert tone="info">
											No destinations yet. Add a destination, then pick it here.
											<a href="/destinations/new">Add destination</a>
										</Alert>
									{:else}
										<fieldset class="field">
											<legend class="field-label">Destinations</legend>
											<div class="dest-picks">
												{#each destinations as d (d.id)}
													<label class="check-row dest-pick">
														<input
															type="checkbox"
															checked={routeDestIds[d.id] ?? false}
															onchange={(e) =>
																(routeDestIds = {
																	...routeDestIds,
																	[d.id]: e.currentTarget.checked
																})}
														/>
														<span class="check-text">
															<span class="row">
																<span class="strong">{d.name}</span>
																{#if d.paused}<span class="chip chip-warning">Paused</span>{/if}
																{#if d.signing_secret_hint}
																	<span class="chip chip-neutral">Signed</span>
																{:else}
																	<span class="chip chip-neutral">Unsigned</span>
																{/if}
															</span>
															<span class="check-hint mono break">
																{d.method}
																{d.url} · {hostOf(d.url)}
															</span>
														</span>
													</label>
												{/each}
											</div>
										</fieldset>
									{/if}
									{#if routeShowErrors && routeEnabled && Object.values(routeDestIds).every((v) => !v)}
										<p class="field-error" role="alert">
											<Icon name="alert-circle" size={15} /> Add at least one destination, or turn this
											route off.
										</p>
									{/if}
								</section>

								<div class="form-actions">
									<Button variant="secondary" onclick={requestCancelRoute} disabled={routeBusy}>
										Cancel
									</Button>
									<Button
										variant="primary"
										busy={routeBusy}
										busyLabel="Saving…"
										onclick={saveRoute}
									>
										{editingRoute ? 'Save route' : 'Create route'}
									</Button>
								</div>
							</div>
						</div>
					</div>
				{:else}
					<div class="spread">
						<p class="small muted">
							{routes.length === 0
								? 'Routes send matching events to destinations.'
								: `${pluralize(routes.length, 'route')} · ${enabledRouteCount} enabled`}
						</p>
						<Button variant="primary" onclick={requestOpenNewRoute}>
							<Icon name="plus" size={15} /> New route
						</Button>
					</div>

					{#if routes.length === 0}
						<div class="panel">
							<EmptyState icon="routes" title="No routes yet">
								Routes send matching events to destinations. Events are still stored without one.
								{#snippet actions()}
									<Button variant="primary" onclick={requestOpenNewRoute}>Create route</Button>
								{/snippet}
							</EmptyState>
						</div>
					{:else}
						<ul class="route-list">
							{#each routes as route (route.id)}
								<li class="route-row">
									<div class="route-main">
										<div class="row">
											<span class="strong">{route.name}</span>
											{#if route.enabled}
												<span class="chip chip-success">
													<Icon name="check-circle" size={13} /> Enabled
												</span>
											{:else}
												<span class="chip chip-neutral">
													<Icon name="pause" size={13} /> Disabled
												</span>
											{/if}
											<span class="chip chip-neutral">
												{route.transform === 'envelope' ? 'JSON envelope' : 'Original body'}
											</span>
										</div>
										<p class="small muted break">
											{#if !route.filter || route.filter.conditions.length === 0}
												All events
											{:else}
												{route.filter.match === 'any' ? 'Match any' : 'Match all'}:
												{route.filter.conditions
													.map(
														(c) =>
															`${c.field}${c.name ? ` ${c.name}` : ''} ${c.op.replaceAll('_', ' ')}${c.op !== 'exists' && c.op !== 'does_not_exist' ? ` ${c.value ?? ''}` : ''}`
													)
													.join(route.filter.match === 'any' ? ' or ' : ' and ')}
											{/if}
										</p>
										<div class="row">
											{#each route.destinations as d (d.id)}
												<a class="chip chip-info" href="/destinations/{d.id}">{d.name}</a>
											{:else}
												<span class="chip chip-warning">No destinations</span>
											{/each}
										</div>
									</div>
									<div class="row route-actions">
										<Button
											variant="secondary"
											size="sm"
											busy={routeToggleBusy === route.id}
											onclick={() => toggleRouteEnabled(route)}
										>
											{route.enabled ? 'Disable' : 'Enable'}
										</Button>
										<Button variant="secondary" size="sm" onclick={() => requestEditRoute(route)}>
											Edit
										</Button>
										<Button
											variant="quiet-danger"
											size="sm"
											onclick={() => {
												routeDeleteError = null;
												routeDeleteTarget = route;
												routeDeleteOpen = true;
											}}
										>
											Delete
										</Button>
									</div>
								</li>
							{/each}
						</ul>
					{/if}
				{/if}
			</div>
		{/if}
	</div>

	<!-- Edit endpoint dialog -->
	<Dialog
		bind:open={editOpen}
		title="Edit endpoint"
		description="Update the endpoint name, ingress slug, and request verification."
		size="lg"
		busy={editBusy}
		onclose={() => (editOpen = false)}
	>
		{#if editError}
			<Alert tone="danger">{editError}</Alert>
		{/if}
		<section class="stack">
			<div class="form-section-head">
				<h3 class="section-title">General</h3>
			</div>
			<Input
				id="edit-name"
				label="Name"
				bind:value={editName}
				error={editErrors.name}
				oninput={() => (editErrors.name = undefined)}
			/>
			<Input
				id="edit-slug"
				label="Ingress slug"
				prefix="/"
				mono
				hint="Your webhook URL is your base URL followed by this slug. Changing it stops the old URL immediately."
				autocomplete="off"
				spellcheck={false}
				bind:value={editSlug}
				error={editErrors.slug}
				oninput={() => (editErrors.slug = undefined)}
			/>
		</section>

		<section class="stack">
			<div class="form-section-head">
				<h3 class="section-title">Request verification</h3>
			</div>
			<Field
				label="Verification scheme"
				for="edit-preset"
				hint={editPreset !== 'none'
					? 'A signing secret is required for verification. Rotate it any time after saving.'
					: 'Requests are stored without signature verification.'}
			>
				<select id="edit-preset" class="select" bind:value={editPreset}>
					<option value="none">None</option>
					<option value="posthook">{presetLabel('posthook')}</option>
					<option value="github">{presetLabel('github')}</option>
					<option value="stripe">{presetLabel('stripe')}</option>
				</select>
			</Field>
			<div class="secret-state">
				<div class="stack-sm">
					<span class="field-label">Signing secret</span>
					{#if endpoint.secret_hint}
						<span class="mono small">Secret set ····{endpoint.secret_hint}</span>
					{:else}
						<span class="small muted">No signing secret</span>
					{/if}
					{#if endpoint.previous_secret_hint && endpoint.previous_secret_until_ms}
						<span class="small muted">
							Previous secret ····{endpoint.previous_secret_hint} valid until
							<TimeText ms={endpoint.previous_secret_until_ms} mode="absolute" zone />.
						</span>
					{/if}
				</div>
				<Button variant="secondary" size="sm" onclick={startRotate}>
					<Icon name="rotate" size={14} /> Rotate secret
				</Button>
			</div>
			<label class="check-row">
				<input type="checkbox" bind:checked={editReject} />
				<span class="check-text">
					<span>Reject invalid requests</span>
					<span class="check-hint">
						Requests with a missing or invalid signature get 401 and aren't stored.
					</span>
				</span>
			</label>
			<Input
				id="edit-tolerance"
				label="Replay tolerance (seconds)"
				hint="Requests repeating the same idempotency key within this window are flagged as duplicates."
				type="number"
				inputmode="numeric"
				min={0}
				max={86400}
				bind:value={editTolerance}
				error={editErrors.tolerance}
				oninput={() => (editErrors.tolerance = undefined)}
			/>
		</section>

		{#snippet footer()}
			<Button variant="secondary" onclick={() => (editOpen = false)} disabled={editBusy}>
				Cancel
			</Button>
			<Button variant="primary" busy={editBusy} busyLabel="Saving…" onclick={saveEdit}>
				Save changes
			</Button>
		{/snippet}
	</Dialog>

	<ConfirmDialog
		bind:open={rotateOpen}
		title={rotateCopy.title}
		body={rotateCopy.body}
		confirmLabel="Rotate secret"
		busyLabel="Rotating…"
		tone="primary"
		busy={rotateBusy}
		error={rotateError}
		onclose={() => (rotateOpen = false)}
		onconfirm={rotateSecret}
	/>

	<SecretDialog
		bind:open={secretDialogOpen}
		title={secretTitle}
		valueLabel="Signing secret"
		value={revealedSecret}
		warning={rotateCopy.warning}
		onclose={closeSecretDialog}
	/>

	<ConfirmDialog
		bind:open={rotateUrlOpen}
		title={`Rotate ingress URL for “${endpoint.name}”?`}
		body="A new random ingress URL is generated. The current ingress URL stops working immediately and returns 404. Events and deliveries are kept, but senders using the old URL must be updated to the new one."
		confirmLabel="Rotate URL"
		busyLabel="Rotating…"
		tone="primary"
		busy={rotateUrlBusy}
		error={rotateUrlError}
		onclose={() => (rotateUrlOpen = false)}
		onconfirm={rotateUrl}
	/>

	<ConfirmDialog
		bind:open={deleteOpen}
		title={`Delete endpoint “${endpoint.name}”?`}
		body={`This permanently deletes the endpoint, its ${pluralize(endpoint.route_count, 'route')}, ${pluralize(endpoint.event_count, 'event')} and their deliveries. The ingress URL stops working immediately. This can't be undone.`}
		confirmLabel="Delete endpoint"
		busyLabel="Deleting…"
		busy={deleteBusy}
		error={deleteError}
		onclose={() => (deleteOpen = false)}
		onconfirm={deleteEndpoint}
	/>

	<ConfirmDialog
		bind:open={routeDiscardOpen}
		title="Discard unsaved route changes?"
		body="Your edits to this route haven't been saved. Leaving now will discard them."
		confirmLabel="Discard changes"
		onclose={cancelDiscardRoute}
		onconfirm={confirmDiscardRoute}
	/>

	<ConfirmDialog
		bind:open={routeDeleteOpen}
		title={`Delete route “${routeDeleteTarget?.name ?? ''}”?`}
		body="Future events won't be sent along it. Existing deliveries and logs stay."
		confirmLabel="Delete route"
		busy={routeDeleteBusy}
		error={routeDeleteError}
		onclose={() => {
			routeDeleteOpen = false;
			routeDeleteTarget = null;
		}}
		onconfirm={deleteRoute}
	/>
{/if}

<style>
	.ingress-box {
		min-width: 0;
	}

	.ingress-url-actions {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		flex-wrap: wrap;
		margin-top: var(--space-2);
	}

	.ingress-copy {
		display: inline-flex;
		flex: 0 0 auto;
		margin-left: auto;
	}

	.tab-count {
		font-family: var(--font-mono);
		font-size: var(--text-mono-xs);
		color: var(--color-ink-soft);
	}

	.error-list {
		list-style: disc;
		padding-left: var(--space-5);
	}

	.transform-options {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
	}

	@media (min-width: 640px) {
		.transform-options {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.transform-card {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		padding: var(--space-3);
		border: 1px solid var(--color-border-control);
		border-radius: var(--radius-control);
		background: var(--color-surface);
		cursor: pointer;
		font-size: var(--text-sm);
	}

	.transform-card:has(input:checked) {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
	}

	.transform-card input {
		margin-top: 2px;
		width: 18px;
		height: 18px;
		flex: 0 0 auto;
	}

	.dest-picks {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.dest-pick {
		align-items: flex-start;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-control);
		background: var(--color-surface);
	}

	.route-list {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--color-hairline);
		border-radius: var(--radius-surface);
		background: var(--color-surface);
	}

	.route-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--color-hairline);
	}

	.route-row:last-child {
		border-bottom: 0;
	}

	.route-main {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
		flex: 1 1 320px;
	}

	.route-actions {
		flex: 0 0 auto;
		align-self: center;
	}
</style>
