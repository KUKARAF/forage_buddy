// Uploads photos the moment they're added, a few at a time, tracking each
// one's progress separately so a single failure never affects the others.
import { ApiError, type UploadCallbacks } from '$lib/api/client';

export type UploadStatus = 'queued' | 'uploading' | 'processing' | 'done' | 'failed';

export interface UploadItem {
	id: string;
	file: File;
	/** Object URL for the local preview. */
	url: string;
	status: UploadStatus;
	/** Fraction of the file sent, 0..1. */
	progress: number;
	error: string | null;
	/** Server-side photo id once `done`. */
	photoId: string | null;
}

// Enough to keep several photos moving without splitting a weak outdoor
// connection so thinly that every upload crawls.
const MAX_PARALLEL = 3;

export class UploadQueue {
	items = $state<UploadItem[]>([]);

	// Bookkeeping only, never rendered, so it doesn't need to be reactive.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#aborts = new Map<string, AbortController>();
	#upload: (file: File, callbacks: UploadCallbacks) => Promise<{ id: string }>;
	#onuploaded?: () => void;

	constructor(
		upload: (file: File, callbacks: UploadCallbacks) => Promise<{ id: string }>,
		onuploaded?: () => void
	) {
		this.#upload = upload;
		this.#onuploaded = onuploaded;
	}

	get doneCount(): number {
		return this.items.filter((i) => i.status === 'done').length;
	}
	get failedCount(): number {
		return this.items.filter((i) => i.status === 'failed').length;
	}
	/** True while anything is still queued or in flight. */
	get busy(): boolean {
		return this.items.some((i) => i.status !== 'done' && i.status !== 'failed');
	}

	add(files: File[]) {
		for (const file of files) {
			this.items.push({
				id: crypto.randomUUID(),
				file,
				url: URL.createObjectURL(file),
				status: 'queued',
				progress: 0,
				error: null,
				photoId: null
			});
		}
		this.#pump();
	}

	retry(id: string) {
		const item = this.items.find((i) => i.id === id);
		if (item?.status !== 'failed') return;
		item.status = 'queued';
		item.progress = 0;
		item.error = null;
		this.#pump();
	}

	/** Drop an item, cancelling its upload if needed. Returns its server-side
	 * photo id if it had already finished, so the caller can clean up. */
	remove(id: string): string | null {
		const idx = this.items.findIndex((i) => i.id === id);
		if (idx === -1) return null;
		const { url, photoId } = this.items[idx];
		this.items.splice(idx, 1);
		URL.revokeObjectURL(url);
		this.#aborts.get(id)?.abort();
		return photoId;
	}

	/** Cancel and drop everything; returns the ids that had finished. */
	clear(): string[] {
		return this.items
			.map((i) => i.id)
			.map((id) => this.remove(id))
			.filter((photoId) => photoId !== null);
	}

	#pump() {
		while (this.#aborts.size < MAX_PARALLEL) {
			const next = this.items.find((i) => i.status === 'queued');
			if (!next) return;
			void this.#run(next);
		}
	}

	async #run(item: UploadItem) {
		const abort = new AbortController();
		this.#aborts.set(item.id, abort);
		item.status = 'uploading';
		try {
			const photo = await this.#upload(item.file, {
				signal: abort.signal,
				onprogress: (fraction) => {
					item.progress = fraction;
					// All bytes sent; the server is now resizing and saving.
					if (fraction >= 1) item.status = 'processing';
				}
			});
			item.photoId = photo.id;
			item.progress = 1;
			item.status = 'done';
			this.#onuploaded?.();
		} catch (err) {
			item.status = 'failed';
			item.error = err instanceof ApiError ? err.message : 'Could not upload that photo.';
		} finally {
			this.#aborts.delete(item.id);
			this.#pump();
		}
	}
}
