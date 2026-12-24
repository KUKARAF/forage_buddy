<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createSighting, uploadStagedPhoto, deleteStagedPhoto, ApiError } from '$lib/api/client';
	import { IS_APP } from '$lib/api/deviceToken';
	import { getCurrentLocation, GeolocationError, type GeoResult } from '$lib/app/geolocation';
	import { datetimeLocalToRfc3339, nowAsDatetimeLocal } from '$lib/format';
	import { UploadQueue } from '$lib/uploadQueue.svelte';
	import UploadTile from '$lib/components/UploadTile.svelte';
	import CameraCapture from '$lib/components/CameraCapture.svelte';

	// Photos start uploading as soon as they're picked, before the sighting
	// exists; creating it then just attaches them.
	const uploads = new UploadQueue(uploadStagedPhoto);
	let location = $state<GeoResult | null>(null);
	let locating = $state(false);
	let locationError = $state<string | null>(null);
	let observedAt = $state(nowAsDatetimeLocal());
	let notes = $state('');
	let submitting = $state(false);
	// Create was tapped while photos were still uploading: hold on, and finish
	// the job once they're in.
	let waitingForUploads = $state(false);
	let submitError = $state<string | null>(null);

	let cameraOpen = $state(false);
	let cameraUnavailableMessage = $state<string | null>(null);
	let galleryInput: HTMLInputElement | undefined = $state();

	function discardStaged(photoId: string) {
		// Best effort — the server drops unclaimed photos on its own anyway.
		deleteStagedPhoto(photoId).catch(() => {});
	}

	function removePhoto(id: string) {
		const photoId = uploads.remove(id);
		if (photoId !== null) discardStaged(photoId);
	}

	// There is no reliable in-app camera on Android today: the WebView's
	// onShowFileChooser doesn't honor <input capture> the way a full browser
	// does (it always opens the generic picker, confirmed on-device), and
	// getUserMedia can't get a real permission grant either (Tauri's Android
	// webview doesn't bridge it). Rather than ship a "Take a photo" button
	// that silently opens a photo picker instead, the app build only offers
	// the picker directly (take the photo with the regular camera app, then
	// pick it here) — no misleading camera affordance. The web build keeps
	// the nice in-app live camera via getUserMedia, which works normally in
	// an ordinary browser.
	function openCamera() {
		cameraUnavailableMessage = null;
		cameraOpen = true;
	}

	function onCameraDone(files: File[]) {
		cameraOpen = false;
		uploads.add(files);
	}

	function onCameraCancel() {
		cameraOpen = false;
	}

	function onCameraUnavailable() {
		cameraOpen = false;
		cameraUnavailableMessage = 'Camera not available — choose a photo instead.';
		galleryInput?.click();
	}

	function onGalleryChange(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const files = input.files ? Array.from(input.files) : [];
		input.value = '';
		uploads.add(files);
	}

	let created = false;
	onDestroy(() => {
		const photoIds = uploads.clear();
		if (!created) photoIds.forEach(discardStaged);
	});

	async function useMyLocation() {
		locating = true;
		locationError = null;
		try {
			location = await getCurrentLocation();
		} catch (err) {
			locationError =
				err instanceof GeolocationError ? err.message : 'Could not get your location.';
		} finally {
			locating = false;
		}
	}

	// Auto-fill location on open instead of making the user tap a button —
	// this is a field tool, location should just be there. Still fully
	// optional/editable: failure (denied, services off, no fix yet) just
	// leaves the "Use my location" button available as a manual retry,
	// same as before.
	onMount(() => {
		void useMyLocation();
	});

	function clearLocation() {
		location = null;
		locationError = null;
	}

	function submit() {
		submitError = null;
		if (uploads.items.length === 0) {
			submitError = 'Add a photo to continue — triage needs at least one.';
			return;
		}
		waitingForUploads = true;
	}

	$effect(() => {
		if (!waitingForUploads || uploads.busy) return;
		waitingForUploads = false;
		if (uploads.failedCount > 0) {
			submitError = "Some photos didn't upload — retry or remove them, then create the sighting.";
		} else if (uploads.items.length > 0) {
			void create();
		}
	});

	async function create() {
		submitting = true;
		try {
			const sighting = await createSighting({
				lat: location?.lat,
				lon: location?.lon,
				location_accuracy_m: location?.accuracyM ?? undefined,
				observed_at: datetimeLocalToRfc3339(observedAt),
				notes: notes.trim() ? notes.trim() : undefined,
				staged_photo_ids: uploads.items.map((i) => i.photoId).filter((id) => id !== null)
			});
			created = true;
			await goto(resolve('/sightings/[id]', { id: sighting.id }));
		} catch (err) {
			submitError = err instanceof ApiError ? err.message : 'Could not create the sighting.';
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>New sighting — Forage Buddy</title>
</svelte:head>

<h1>New sighting</h1>
<p class="muted">
	Snap a clear photo, note where and when, and we'll give you a fast genus guess — or tell you what
	other photo would help.
</p>

<form
	onsubmit={(e) => {
		e.preventDefault();
		void submit();
	}}
>
	<div class="field">
		<span class="field-label">Photos</span>

		{#if uploads.items.length > 0}
			<div class="photo-grid">
				{#each uploads.items as item (item.id)}
					<UploadTile
						{item}
						disabled={submitting}
						onremove={() => removePhoto(item.id)}
						onretry={() => uploads.retry(item.id)}
					/>
				{/each}
			</div>
		{/if}

		<div class="capture-actions">
			{#if !IS_APP}
				<button type="button" class="btn" disabled={submitting} onclick={openCamera}
					>📷 Take a photo</button
				>
				<button
					type="button"
					class="btn secondary"
					disabled={submitting}
					onclick={() => galleryInput?.click()}
				>
					🖼️ Choose photo(s)
				</button>
			{:else}
				<!-- No in-app camera on Android today (see the openCamera comment) —
				     one honest action: take the photo with your camera app, then
				     pick it here. -->
				<button
					type="button"
					class="btn"
					disabled={submitting}
					onclick={() => galleryInput?.click()}
				>
					📷 Add photo(s)
				</button>
			{/if}
		</div>

		<!-- Gallery/file picker. Also the web build's fallback when getUserMedia
		     is unavailable/denied. -->
		<input
			bind:this={galleryInput}
			class="visually-hidden"
			type="file"
			accept="image/*"
			multiple
			onchange={onGalleryChange}
		/>

		{#if cameraUnavailableMessage}
			<p class="muted small">{cameraUnavailableMessage}</p>
		{/if}
	</div>

	<div class="field">
		<label for="observed-at">When</label>
		<input id="observed-at" type="datetime-local" bind:value={observedAt} />
	</div>

	<div class="field">
		<span class="field-label">Where (optional)</span>
		{#if location}
			<div class="location-chip">
				<span>{location.lat.toFixed(5)}, {location.lon.toFixed(5)}</span>
				{#if location.accuracyM !== null}
					<span class="muted small">±{Math.round(location.accuracyM)} m</span>
				{/if}
				<button type="button" class="btn secondary small-btn" onclick={clearLocation}>Clear</button>
			</div>
		{:else}
			<button type="button" class="btn secondary" onclick={useMyLocation} disabled={locating}>
				{locating ? 'Getting location…' : '📍 Use my location'}
			</button>
			{#if locationError}
				<p class="error-text">{locationError}</p>
			{/if}
		{/if}
	</div>

	<div class="field">
		<label for="notes">Notes (optional)</label>
		<textarea
			id="notes"
			bind:value={notes}
			placeholder="Habitat, smell, texture, anything that might help…"></textarea>
	</div>

	{#if submitError}
		<p class="error-text">{submitError}</p>
	{/if}

	<button class="btn" type="submit" disabled={submitting || waitingForUploads}>
		{#if submitting}
			Creating…
		{:else if waitingForUploads}
			Finishing uploads ({uploads.doneCount}/{uploads.items.length})…
		{:else}
			Create sighting
		{/if}
	</button>
</form>

{#if cameraOpen}
	<CameraCapture
		ondone={onCameraDone}
		oncancel={onCameraCancel}
		onunavailable={onCameraUnavailable}
	/>
{/if}

<style>
	.field-label {
		display: block;
		font-weight: 600;
		font-size: 14px;
		margin-bottom: 6px;
	}

	.photo-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
		gap: 10px;
		margin-bottom: 12px;
	}
	.capture-actions {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
	}

	.location-chip {
		display: flex;
		align-items: center;
		gap: 10px;
		background: var(--tag-bg);
		border: 1px solid var(--line);
		border-radius: var(--radius-btn);
		padding: 10px 12px;
		flex-wrap: wrap;
	}
	.small-btn {
		min-height: 36px;
		padding: 6px 12px;
	}
	.small {
		font-size: 12.5px;
	}

	.error-text {
		color: var(--red);
		font-size: 13.5px;
		margin: 6px 0;
	}
</style>
