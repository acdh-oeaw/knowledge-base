import type { Locator, Page } from "@playwright/test";

import { waitForModalAnimation } from "@/e2e/lib/fixtures/modal";
import { fillSearchAndWaitForUrl } from "@/e2e/lib/fixtures/search";

const ASSETS_PATH = "/en/dashboard/website/assets";

/**
 * The media library dialog is not a standalone page — it is embedded in admin forms. We open it
 * from the persons create form, which exposes the image picker trigger.
 */
const MEDIA_LIBRARY_HOST_PATH = "/en/dashboard/administrator/persons/create";

export class AssetsPage {
	readonly page: Page;

	constructor(page: Page) {
		this.page = page;
	}

	// ---------------------------------------------------------------------------
	// Assets list page (`/dashboard/website/assets`)
	// ---------------------------------------------------------------------------

	async goto(): Promise<void> {
		await this.page.goto(ASSETS_PATH);
		await this.page.waitForURL(`**${ASSETS_PATH}`);
	}

	/** Types into the list search field and waits for the `q` URL param to settle. */
	async search(query: string): Promise<void> {
		await fillSearchAndWaitForUrl(this.page, ASSETS_PATH, query);
	}

	assetCardByLabel(label: string): Locator {
		return this.page.getByRole("listitem").filter({ hasText: label });
	}

	async openUploadAssetDialog(): Promise<Locator> {
		await this.goto();
		await this.page.getByRole("button", { name: "Upload asset" }).click();
		const dialog = this.page.getByRole("dialog", { name: "Upload asset" });
		await dialog.waitFor({ state: "visible" });
		await waitForModalAnimation(this.page);
		return dialog;
	}

	async selectUploadPrefix(dialog: Locator, prefix: string): Promise<void> {
		await dialog.getByRole("button", { name: /Prefix/ }).click();
		await this.page.getByRole("option", { name: prefix, exact: true }).click();
	}

	/** Uploads a file under the dialog's default `images` prefix, through the upload dialog. */
	async uploadAsset(file: Parameters<Locator["setInputFiles"]>[0], label: string): Promise<void> {
		const dialog = await this.openUploadAssetDialog();
		await dialog.locator('input[type="file"]').setInputFiles(file);
		await dialog.getByLabel("Label").fill(label);
		await dialog.getByRole("button", { name: "Upload", exact: true }).click();
		await dialog.waitFor({ state: "hidden" });
	}

	// ---------------------------------------------------------------------------
	// Media library dialog (embedded in forms, backed by `/api/assets`)
	// ---------------------------------------------------------------------------

	/**
	 * Navigates to `hostPath` and opens the dialog from its image picker. Pass a different host for a
	 * picker with several prefixes — the persons form only offers `avatars`.
	 */
	async openMediaLibraryDialog(hostPath = MEDIA_LIBRARY_HOST_PATH): Promise<Locator> {
		await this.page.goto(hostPath);
		return this.reopenMediaLibraryDialog();
	}

	/** Opens the dialog again from the picker on the current page, without navigating. */
	async reopenMediaLibraryDialog(): Promise<Locator> {
		await this.page.getByRole("button", { name: /^(Select|Change) image$/ }).click();
		const dialog = this.page.getByRole("dialog", { name: "Media library" });
		await dialog.waitFor({ state: "visible" });
		await waitForModalAnimation(this.page);
		return dialog;
	}

	/**
	 * Closes via the footer's cancel button rather than `Escape`: with focus in the asset grid,
	 * `Escape` clears the grid's selection instead of dismissing the dialog.
	 */
	async closeMediaLibraryDialog(dialog: Locator): Promise<void> {
		await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
		await dialog.waitFor({ state: "hidden" });
	}

	/**
	 * Types into the dialog search field and resolves with the `/api/assets` response for the search
	 * request, so callers can assert the request succeeded (the query hits `getMediaLibraryAssets`).
	 */
	async searchInMediaLibrary(dialog: Locator, query: string): ReturnType<Page["waitForResponse"]> {
		const responsePromise = this.page.waitForResponse(
			(response) =>
				response.url().includes("/api/assets") &&
				new URL(response.url()).searchParams.get("q") === query,
		);
		await dialog.getByRole("searchbox").fill(query);
		return responsePromise;
	}

	mediaLibraryAssetByLabel(dialog: Locator, label: string): Locator {
		return dialog.getByRole("gridcell", { name: label });
	}

	// ---------------------------------------------------------------------------
	// Edit asset metadata dialog (opened from a card on the assets list page)
	// ---------------------------------------------------------------------------

	/**
	 * Opens the metadata dialog on the card for `label`, and waits until its license options have
	 * arrived — they are fetched after the dialog opens and grow its content when they replace the
	 * loading placeholder, so measuring before they land measures the wrong layout.
	 */
	async openEditAssetMetadataDialog(label: string): Promise<Locator> {
		await this.goto();
		await this.search(label);

		await this.assetCardByLabel(label)
			.first()
			.getByRole("button", { name: "Edit metadata" })
			.click();

		const dialog = this.page.getByRole("dialog", { name: "Edit asset metadata" });
		await dialog.waitFor({ state: "visible" });
		await dialog.getByRole("progressbar", { name: "Loading..." }).waitFor({ state: "detached" });
		await waitForModalAnimation(this.page);

		return dialog;
	}
}
