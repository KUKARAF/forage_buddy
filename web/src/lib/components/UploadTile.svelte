<script lang="ts">
	// A local photo preview with a small circular upload indicator in the corner.
	import type { UploadItem } from '$lib/uploadQueue.svelte';

	let {
		item,
		onremove,
		onretry,
		disabled = false
	}: {
		item: UploadItem;
		onremove: () => void;
		onretry: () => void;
		disabled?: boolean;
	} = $props();

	const RADIUS = 13;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
	const percent = $derived(Math.round(item.progress * 100));
	const label = $derived(
		{
			queued: 'Waiting to upload',
			uploading: 'Uploading',
			processing: 'Saving photo',
			done: 'Uploaded',
			failed: 'Upload failed'
		}[item.status]
	);
</script>

<div class="photo-thumb" class:failed={item.status === 'failed'}>
	<img src={item.url} alt="Selected specimen" />

	{#if item.status === 'failed'}
		<button type="button" class="retry" onclick={onretry} {disabled} title={item.error}>
			↻ Retry
		</button>
	{:else}
		<div
			class="ring {item.status}"
			role="progressbar"
			aria-label={label}
			aria-valuemin="0"
			aria-valuemax="100"
			aria-valuenow={percent}
			title={label}
		>
			<svg viewBox="0 0 32 32" aria-hidden="true">
				<circle class="track" cx="16" cy="16" r={RADIUS} />
				<circle
					class="bar"
					cx="16"
					cy="16"
					r={RADIUS}
					stroke-dasharray={CIRCUMFERENCE}
					stroke-dashoffset={CIRCUMFERENCE *
						(1 - (item.status === 'processing' ? 0.75 : item.progress))}
				/>
			</svg>
			<span>
				{#if item.status === 'done'}✓{:else if item.status === 'uploading'}{percent}{/if}
			</span>
		</div>
	{/if}

	<button
		type="button"
		class="thumb-remove"
		onclick={onremove}
		{disabled}
		aria-label="Remove this photo"
	>
		✕
	</button>
</div>

<style>
	.photo-thumb {
		position: relative;
		aspect-ratio: 1;
		border-radius: var(--radius-card);
		overflow: hidden;
		border: 1px solid var(--line);
		background: var(--tag-bg);
	}
	.photo-thumb.failed {
		border: 2px solid var(--red);
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.failed img {
		opacity: 0.5;
	}

	.thumb-remove {
		position: absolute;
		top: 6px;
		right: 6px;
		width: 26px;
		height: 26px;
		min-height: 0;
		border-radius: 999px;
		border: none;
		background: var(--red);
		color: var(--btn-ink);
		font-size: 13px;
		line-height: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
	}
	.retry {
		position: absolute;
		left: 6px;
		right: 6px;
		bottom: 6px;
		min-height: 32px;
		padding: 4px;
		border: none;
		border-radius: 999px;
		background: var(--forest);
		color: var(--btn-ink);
		font-size: 12.5px;
		font-weight: 600;
	}

	/* Always dark, whatever the theme: it sits on top of a photo. */
	.ring {
		position: absolute;
		right: 6px;
		bottom: 6px;
		width: 36px;
		height: 36px;
		border-radius: 999px;
		background: rgba(10, 15, 8, 0.78);
		color: #fff;
	}
	.ring svg {
		width: 100%;
		height: 100%;
		display: block;
		transform: rotate(-90deg);
	}
	.ring circle {
		fill: none;
		stroke-width: 3;
	}
	.track {
		stroke: rgba(255, 255, 255, 0.25);
	}
	.bar {
		stroke: #9fd36a;
		stroke-linecap: round;
		transition: stroke-dashoffset 0.2s linear;
	}
	.queued .bar {
		stroke: none;
	}
	.processing svg {
		animation: spin 0.9s linear infinite;
	}
	.done {
		background: var(--forest);
	}
	.ring span {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 11px;
		font-weight: 700;
	}
	.done span {
		font-size: 16px;
	}
	@keyframes spin {
		from {
			transform: rotate(-90deg);
		}
		to {
			transform: rotate(270deg);
		}
	}
</style>
