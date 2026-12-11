import { codeBlockLanguageIds } from "@dariah-eric/database/code-block-languages";
import { diagramSyntaxes } from "@dariah-eric/database/diagram-syntaxes";
import { type ImageCaptionMode, resolveImageCaption } from "@dariah-eric/database/image-captions";
import {
	annotateEntityLinkTargets,
	annotateLinkTargets,
	collectLinkTargetAssetKeys,
	collectLinkTargetEntityIds,
} from "@dariah-eric/database/link-targets";
import { getLinkTargetAssets } from "@dariah-eric/database/link-targets-service";
import {
	annotatePlaceholderValues,
	collectPlaceholderValueKinds,
} from "@dariah-eric/database/placeholder-values";
import { getPlaceholderValues } from "@dariah-eric/database/placeholder-values-service";
import { collectQuoteAuthorReferences, mapQuoteAuthors } from "@dariah-eric/database/quote-authors";
import * as schema from "@dariah-eric/database/schema";
import type { JSONContent } from "@tiptap/core";
import * as v from "valibot";

import { getAssetDownloadUrl, getDownloadFilename } from "@/lib/asset-download";
import { annotateDiagrams } from "@/lib/diagrams";
import { getEmbedUrl } from "@/lib/embed-url";
import { type Image, generateImageUrl, toImageAsset } from "@/lib/images";
import {
	getEntityImagesByDocumentId,
	getEntityRefsByDocumentId,
	getEntityVersionLocaleId,
} from "@/lib/relations";
import { ImageObjectSchema } from "@/lib/schemas";
import type { Database, Transaction } from "@/middlewares/db";
import { alias, eq, inArray } from "@/services/db/sql";
import { imageWidth } from "~/config/api.config";

/**
 * The image on a content block: {@link ImageSchema} without its caption.
 *
 * Blocks resolve the caption for their own placement and report it next to the block, so carrying
 * the asset's own caption inside the image too would contradict the resolved one (see
 * `resolveImageCaption`).
 *
 * Derived from {@link ImageSchema} rather than spelled out, which is what these four blocks used to
 * do. Responses are parsed through these schemas before they are sent (see `validate` in every
 * route), so a field the schema does not declare is not merely undocumented — it is stripped. The
 * inline objects kept serving `url`/`alt`/`license` after `srcUrl`, `width` and `height` were added
 * to every other image in the api, and nothing failed to say so.
 */
const BlockImageSchema = v.pipe(
	v.omit(ImageObjectSchema, ["caption"]),
	v.description(
		"An image on a content block: the same shape as `Image`, without the caption the block reports itself",
	),
	v.metadata({ ref: "BlockImage" }),
);

/** The values a `codeBlock` node's `attrs.language` may hold, as the description lists them. */
const codeBlockLanguageList = codeBlockLanguageIds.map((id) => `\`${id}\``).join(", ");

/** The values a `diagram` node's `attrs.syntax` may hold, as the description lists them. */
const diagramSyntaxList = diagramSyntaxes.map((syntax) => `\`${syntax}\``).join(", ");

export const RichTextContentBlockSchema = v.object({
	type: v.literal("rich_text"),
	content: v.pipe(
		v.any(),
		// Every other node maps onto one element, so it needs no explanation here. A footnote does not:
		// rendering it takes assembling something the payload does not spell out. A code block's
		// language is listed because it is a closed vocabulary the renderer has to map to a grammar.
		v.description(
			`Richtext as Tiptap JSON. The inline \`footnote\` node is a marker carrying its own note in \`attrs.content\` (richtext of the same shape): it holds no number, so a renderer numbers the markers by their order across all of an item's content blocks and lists the notes, in that order, at the end of the item. The block \`quoteBlock\` node is a quotation (its content: paragraphs) with a byline in its attributes: \`attrs.authors\`, in order, each either \`{ kind: "person", entityId, name, entity: EntityRef | null, image: Image | null }\` or \`{ kind: "text", name, image: Image | null }\`, images at avatar width, and \`attrs.description\`, richtext of the caption shape saying who they are (may be null). The block \`codeBlock\` node holds plain text (no marks) and \`attrs.language\`: one of ${codeBlockLanguageList}, or null for plain text; a renderer highlights it itself, and treats a language it does not know as plain text. The block \`diagram\` node is a diagram stored as its source only: \`attrs.syntax\` (one of ${diagramSyntaxList}; \`graphviz\` is DOT), \`attrs.source\`, \`attrs.alt\` (its text alternative), and \`attrs.caption\` (richtext of the caption shape, may be null). The API adds \`attrs.svg\`: the drawing as sanitized SVG markup, drawn in \`currentColor\` and sized by its \`viewBox\`, or null where the source does not draw; insert it as is, labelled with \`attrs.alt\` (a short summary; a diagram saved without one may hold null or an empty string). It also adds \`attrs.structure\`, what the drawing shows as text, null where the source does not draw: \`{ title: string | null, isDirected: boolean, nodes: string[], edges: { from: string, to: string, label: string | null }[], groups: { label: string | null, nodes: string[] }[] }\`, every label as drawn, nodes and edges in source order, \`groups\` the boxes drawn around nodes; offer it as a text version of the drawing.`,
		),
	),
});

export const EmbedContentBlockSchema = v.object({
	type: v.literal("embed"),
	/** The URL as entered by the editor. */
	url: v.string(),
	/** `url` normalised to a `youtube-nocookie.com` embed URL, ready for an `<iframe src>`. */
	embedUrl: v.string(),
	/**
	 * The embed's accessible name, for the `<iframe title>` (WCAG technique H64). Never empty, so a
	 * consumer can set the attribute unconditionally: the editor requires the field, and the handful
	 * of rows that predate it fall back to a generic description of the embed.
	 */
	title: v.string(),
	caption: v.nullable(v.any()),
});

export const ImageContentBlockSchema = v.object({
	type: v.literal("image"),
	image: BlockImageSchema,
	caption: v.nullable(v.any()),
	captionSource: v.nullable(v.picklist(["asset", "block"])),
	layout: v.picklist(schema.imageLayoutEnum),
});

export const DataContentBlockSchema = v.object({
	type: v.literal("data"),
	dataType: v.picklist(schema.dataContentBlockTypesEnum),
	limit: v.nullable(v.number()),
});

export const HeroContentBlockSchema = v.object({
	type: v.literal("hero"),
	title: v.string(),
	eyebrow: v.nullable(v.string()),
	image: v.nullable(BlockImageSchema),
	caption: v.nullable(v.any()),
	captionSource: v.nullable(v.picklist(["asset", "block"])),
	ctas: v.nullable(v.array(v.object({ label: v.string(), url: v.string() }))),
});

export const MediaTextContentBlockSchema = v.object({
	type: v.literal("media_text"),
	image: BlockImageSchema,
	side: v.picklist(schema.mediaTextSideEnum),
	content: v.any(),
	caption: v.nullable(v.any()),
	captionSource: v.nullable(v.picklist(["asset", "block"])),
});

export const GalleryContentBlockSchema = v.object({
	type: v.literal("gallery"),
	layout: v.picklist(schema.galleryLayoutEnum),
	/** The gallery's caption, describing the set. Each item carries its own image's caption. */
	caption: v.nullable(v.any()),
	items: v.array(
		v.object({
			image: BlockImageSchema,
			caption: v.nullable(v.any()),
			captionSource: v.nullable(v.picklist(["asset", "block"])),
		}),
	),
});

/**
 * The blocks a container may hold. A finite list rather than a recursive reference to the union
 * below, because the nesting rules make it finite: a callout and an accordion panel hold flow
 * content, and no container holds another (see `allowedChildBlockTypes` in
 * `@dariah-eric/database`).
 */
export const NestedContentBlockSchema = v.union([
	RichTextContentBlockSchema,
	ImageContentBlockSchema,
	EmbedContentBlockSchema,
	GalleryContentBlockSchema,
	MediaTextContentBlockSchema,
]);

export const CalloutContentBlockSchema = v.object({
	type: v.literal("callout"),
	intent: v.picklist(schema.calloutIntentsEnum),
	title: v.nullable(v.string()),
	/**
	 * The callout's body, as blocks. An image here is an `image` block exactly like one in the page
	 * itself — same resolved url, alt text and licence — rather than a node a consumer would have to
	 * resolve on its own.
	 */
	blocks: v.array(NestedContentBlockSchema),
});

export const AccordionContentBlockSchema = v.object({
	type: v.literal("accordion"),
	items: v.array(
		v.object({
			title: v.string(),
			/** The panel's body, as blocks — see {@link CalloutContentBlockSchema}'s `blocks`. */
			blocks: v.array(NestedContentBlockSchema),
		}),
	),
});

export const ContentBlockSchema = v.union([
	RichTextContentBlockSchema,
	CalloutContentBlockSchema,
	EmbedContentBlockSchema,
	ImageContentBlockSchema,
	DataContentBlockSchema,
	HeroContentBlockSchema,
	AccordionContentBlockSchema,
	MediaTextContentBlockSchema,
	GalleryContentBlockSchema,
]);

export type ContentBlock = v.InferOutput<typeof ContentBlockSchema>;

export type NestedContentBlock = v.InferOutput<typeof NestedContentBlockSchema>;

/**
 * An accordion panel as it comes out of the query, before it is folded into its accordion's
 * `items`. Never part of the payload: a panel is a block in the database because that is what lets
 * it hold blocks, but a consumer only ever sees the accordion.
 */
interface AccordionItemRow {
	type: "accordion_item";
}

type NormalizedBlock = ContentBlock | AccordionItemRow;

type GalleryContentBlock = Extract<ContentBlock, { type: "gallery" }>;
type GalleryItem = GalleryContentBlock["items"][number];

const heroAssets = alias(schema.assets, "hero_assets");
const heroLicenses = alias(schema.licenses, "hero_licenses");
const mediaTextAssets = alias(schema.assets, "media_text_assets");
const mediaTextLicenses = alias(schema.licenses, "media_text_licenses");
const galleryAssets = alias(schema.assets, "gallery_assets");
const galleryLicenses = alias(schema.licenses, "gallery_licenses");

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export async function getContentBlocks(db: Database | Transaction, entityId: string) {
	const rows = await db
		.select({
			fieldId: schema.fields.id,
			fieldName: schema.entityTypesFieldsNames.fieldName,
			blockId: schema.contentBlocks.id,
			blockType: schema.contentBlockTypes.type,
			parentBlockId: schema.contentBlocks.parentBlockId,
			calloutIntent: schema.calloutContentBlocks.intent,
			calloutTitle: schema.calloutContentBlocks.title,
			richTextContent: schema.richTextContentBlocks.content,
			embedUrl: schema.embedContentBlocks.url,
			embedTitle: schema.embedContentBlocks.title,
			embedCaption: schema.embedContentBlocks.caption,
			imageCaption: schema.imageContentBlocks.caption,
			imageCaptionMode: schema.imageContentBlocks.captionMode,
			imageLayout: schema.imageContentBlocks.layout,
			imageKey: schema.assets.key,
			imageWidth: schema.assets.width,
			imageHeight: schema.assets.height,
			imageAspectRatio: schema.assets.aspectRatio,
			imageFocalPointX: schema.assets.focalPointX,
			imageFocalPointY: schema.assets.focalPointY,
			imageMimeType: schema.assets.mimeType,
			imageAlt: schema.assets.alt,
			imageAssetCaption: schema.assets.caption,
			imageLicenseName: schema.licenses.name,
			imageLicenseUrl: schema.licenses.url,
			dataLimit: schema.dataContentBlocks.limit,
			dataType: schema.dataContentBlockTypes.type,
			heroTitle: schema.heroContentBlocks.title,
			heroEyebrow: schema.heroContentBlocks.eyebrow,
			heroImageKey: heroAssets.key,
			heroImageWidth: heroAssets.width,
			heroImageHeight: heroAssets.height,
			heroImageAspectRatio: heroAssets.aspectRatio,
			heroImageFocalPointX: heroAssets.focalPointX,
			heroImageFocalPointY: heroAssets.focalPointY,
			heroImageMimeType: heroAssets.mimeType,
			heroImageAlt: heroAssets.alt,
			heroImageCaption: heroAssets.caption,
			heroLicenseName: heroLicenses.name,
			heroLicenseUrl: heroLicenses.url,
			heroCaption: schema.heroContentBlocks.caption,
			heroCaptionMode: schema.heroContentBlocks.captionMode,
			heroCtas: schema.heroContentBlocks.ctas,
			accordionItemTitle: schema.accordionItemContentBlocks.title,
			mediaTextSide: schema.mediaTextContentBlocks.side,
			mediaTextContent: schema.mediaTextContentBlocks.content,
			mediaTextCaption: schema.mediaTextContentBlocks.caption,
			mediaTextCaptionMode: schema.mediaTextContentBlocks.captionMode,
			mediaTextImageKey: mediaTextAssets.key,
			mediaTextImageWidth: mediaTextAssets.width,
			mediaTextImageHeight: mediaTextAssets.height,
			mediaTextImageAspectRatio: mediaTextAssets.aspectRatio,
			mediaTextImageFocalPointX: mediaTextAssets.focalPointX,
			mediaTextImageFocalPointY: mediaTextAssets.focalPointY,
			mediaTextImageMimeType: mediaTextAssets.mimeType,
			mediaTextImageAlt: mediaTextAssets.alt,
			mediaTextImageCaption: mediaTextAssets.caption,
			mediaTextLicenseName: mediaTextLicenses.name,
			mediaTextLicenseUrl: mediaTextLicenses.url,
			galleryLayout: schema.galleryContentBlocks.layout,
			galleryCaption: schema.galleryContentBlocks.caption,
		})
		.from(schema.fields)
		.innerJoin(
			schema.entityTypesFieldsNames,
			eq(schema.fields.fieldNameId, schema.entityTypesFieldsNames.id),
		)
		.innerJoin(schema.contentBlocks, eq(schema.contentBlocks.fieldId, schema.fields.id))
		.innerJoin(
			schema.contentBlockTypes,
			eq(schema.contentBlocks.typeId, schema.contentBlockTypes.id),
		)
		.leftJoin(
			schema.richTextContentBlocks,
			eq(schema.richTextContentBlocks.id, schema.contentBlocks.id),
		)
		.leftJoin(
			schema.calloutContentBlocks,
			eq(schema.calloutContentBlocks.id, schema.contentBlocks.id),
		)
		.leftJoin(schema.embedContentBlocks, eq(schema.embedContentBlocks.id, schema.contentBlocks.id))
		.leftJoin(schema.imageContentBlocks, eq(schema.imageContentBlocks.id, schema.contentBlocks.id))
		.leftJoin(schema.assets, eq(schema.assets.id, schema.imageContentBlocks.imageId))
		.leftJoin(schema.licenses, eq(schema.licenses.id, schema.assets.licenseId))
		.leftJoin(schema.dataContentBlocks, eq(schema.dataContentBlocks.id, schema.contentBlocks.id))
		.leftJoin(
			schema.dataContentBlockTypes,
			eq(schema.dataContentBlockTypes.id, schema.dataContentBlocks.typeId),
		)
		.leftJoin(schema.heroContentBlocks, eq(schema.heroContentBlocks.id, schema.contentBlocks.id))
		.leftJoin(heroAssets, eq(heroAssets.id, schema.heroContentBlocks.imageId))
		.leftJoin(heroLicenses, eq(heroLicenses.id, heroAssets.licenseId))
		.leftJoin(
			schema.accordionContentBlocks,
			eq(schema.accordionContentBlocks.id, schema.contentBlocks.id),
		)
		.leftJoin(
			schema.accordionItemContentBlocks,
			eq(schema.accordionItemContentBlocks.id, schema.contentBlocks.id),
		)
		.leftJoin(
			schema.mediaTextContentBlocks,
			eq(schema.mediaTextContentBlocks.id, schema.contentBlocks.id),
		)
		.leftJoin(mediaTextAssets, eq(mediaTextAssets.id, schema.mediaTextContentBlocks.imageId))
		.leftJoin(mediaTextLicenses, eq(mediaTextLicenses.id, mediaTextAssets.licenseId))
		// Only the gallery's own row joins here. Its items are one-to-many, so joining them would
		// multiply every other block's row; they are fetched in one follow-up query below instead.
		.leftJoin(
			schema.galleryContentBlocks,
			eq(schema.galleryContentBlocks.id, schema.contentBlocks.id),
		)
		.where(eq(schema.fields.entityVersionId, entityId))
		.orderBy(schema.contentBlocks.position);

	// Group rows by field, preserving position order (already sorted by ORDER BY)
	const fieldMap = new Map<string, { name: string; blocks: Array<ContentBlock> }>();
	const galleryBlocks = new Map<string, GalleryContentBlock>();
	// Every block by id, and the ids of the children each one owns — the two things the nesting pass
	// below needs. Rows arrive in `position` order, and a container's children carry the same
	// `field_id`, so a child is always in this same result and always after its siblings.
	const blocksById = new Map<string, NormalizedBlock>();
	const childIdsByParent = new Map<string, Array<string>>();
	const accordionItemTitles = new Map<string, string>();

	for (const row of rows) {
		if (!fieldMap.has(row.fieldId)) {
			fieldMap.set(row.fieldId, { name: row.fieldName, blocks: [] });
		}

		const block = normalizeRow(row);
		if (block.type === "gallery") {
			galleryBlocks.set(row.blockId, block);
		}

		blocksById.set(row.blockId, block);

		if (row.blockType === "accordion_item") {
			accordionItemTitles.set(row.blockId, row.accordionItemTitle ?? "");
		}

		if (row.parentBlockId != null) {
			const siblings = childIdsByParent.get(row.parentBlockId) ?? [];
			siblings.push(row.blockId);
			childIdsByParent.set(row.parentBlockId, siblings);
			continue;
		}

		// A panel with no accordion is not something the payload can express; it is dropped rather than
		// surfaced as a block of its own. Cannot happen for a well-formed field.
		if (block.type !== "accordion_item") {
			fieldMap.get(row.fieldId)!.blocks.push(block);
		}
	}

	// Filled in before the annotation passes below, so an item's caption gets the same link and
	// placeholder resolution as any other rich text.
	if (galleryBlocks.size > 0) {
		const itemsByBlock = await getGalleryItems(db, [...galleryBlocks.keys()]);
		for (const [blockId, block] of galleryBlocks) {
			block.items = itemsByBlock.get(blockId) ?? [];
		}
	}

	// Children are attached after the gallery items above, so a gallery nested in a callout arrives
	// with its items already in place.
	for (const [parentId, childIds] of childIdsByParent) {
		const parent = blocksById.get(parentId);
		if (parent == null) {
			continue;
		}

		if (parent.type === "callout") {
			parent.blocks = childIds.flatMap((childId) => {
				const child = blocksById.get(childId);
				return child == null ? [] : [child as NestedContentBlock];
			});
			continue;
		}

		if (parent.type === "accordion") {
			parent.items = childIds.flatMap((childId) => {
				const item = blocksById.get(childId);
				if (item?.type !== "accordion_item") {
					return [];
				}

				const blocks = (childIdsByParent.get(childId) ?? []).flatMap((grandChildId) => {
					const child = blocksById.get(grandChildId);
					return child == null ? [] : [child as NestedContentBlock];
				});

				return [{ title: accordionItemTitles.get(childId) ?? "", blocks }];
			});
		}
	}

	const fields = Object.fromEntries(
		[...fieldMap.values()].map(({ name, blocks }) => [name, blocks]),
	);

	// Both passes below resolve references the editor stored deliberately, so that nothing derived —
	// a count, a download url — is ever frozen into the document at authoring time.

	// Placeholder-value nodes are stored as references; attach the current data here (a `value`
	// attribute: number for counts, name array for lists) so consumers render it themselves.
	const placeholderValueKinds = collectPlaceholderValueKinds(fields);
	const withPlaceholderValues =
		placeholderValueKinds.size === 0
			? fields
			: annotatePlaceholderValues(fields, await getPlaceholderValues(db, placeholderValueKinds));

	// Asset-targeted links store only the asset's storage key; attach the download url, filename and
	// size so consumers can render the link (and any file chrome) without knowing our storage layout.
	const withAssetLinks = await annotateAssetLinks(db, withPlaceholderValues);

	// Entity-targeted links store only a document id; attach the page it currently lives at, so a
	// renamed slug moves every link to it.
	const withEntityLinks = await annotateEntityLinks(db, withAssetLinks, entityId);

	// Quote authors store a person's document id or a picture's asset key; attach the person's current
	// name, page and portrait, and the picture itself.
	const withQuoteAuthors = await annotateQuoteAuthors(db, withEntityLinks, entityId);

	// Diagrams store their source; attach the drawing, so consumers insert it rather than run Graphviz.
	// Content without a diagram passes through untouched, and loads nothing.
	return annotateDiagrams(withQuoteAuthors);
}

/**
 * Every gallery's items, in item order, keyed by gallery block id.
 *
 * Items are rendered side by side rather than across the content column, so they are signed at
 * `preview` width like a floated image — not the `featured` width a standalone image gets.
 */
async function getGalleryItems(
	db: Database | Transaction,
	blockIds: Array<string>,
): Promise<Map<string, Array<GalleryItem>>> {
	const rows = await db
		.select({
			blockId: schema.galleryContentBlockItems.galleryContentBlockId,
			caption: schema.galleryContentBlockItems.caption,
			captionMode: schema.galleryContentBlockItems.captionMode,
			imageKey: galleryAssets.key,
			imageWidth: galleryAssets.width,
			imageHeight: galleryAssets.height,
			imageAspectRatio: galleryAssets.aspectRatio,
			imageFocalPointX: galleryAssets.focalPointX,
			imageFocalPointY: galleryAssets.focalPointY,
			imageMimeType: galleryAssets.mimeType,
			imageAlt: galleryAssets.alt,
			imageAssetCaption: galleryAssets.caption,
			licenseName: galleryLicenses.name,
			licenseUrl: galleryLicenses.url,
		})
		.from(schema.galleryContentBlockItems)
		.innerJoin(galleryAssets, eq(galleryAssets.id, schema.galleryContentBlockItems.imageId))
		.leftJoin(galleryLicenses, eq(galleryLicenses.id, galleryAssets.licenseId))
		.where(inArray(schema.galleryContentBlockItems.galleryContentBlockId, blockIds))
		.orderBy(
			schema.galleryContentBlockItems.galleryContentBlockId,
			schema.galleryContentBlockItems.position,
		);

	const itemsByBlock = new Map<string, Array<GalleryItem>>();

	for (const row of rows) {
		const assetImage = generateImageUrl(
			toImageAsset({
				key: row.imageKey,
				alt: row.imageAlt,
				caption: row.imageAssetCaption,
				width: row.imageWidth,
				height: row.imageHeight,
				aspectRatio: row.imageAspectRatio,
				focalPointX: row.imageFocalPointX,
				focalPointY: row.imageFocalPointY,
				mimeType: row.imageMimeType,
				licenseName: row.licenseName,
				licenseUrl: row.licenseUrl,
			}),
			imageWidth.preview,
		);
		// The caption is resolved for the placement, so it is reported once next to the item rather
		// than a second time inside the image — matching how `image` and `hero` report theirs.
		const { caption: _assetCaption, ...image } = assetImage;
		const { caption, source: captionSource } = resolveImageCaption({
			assetCaption: row.imageAssetCaption,
			blockCaption: row.caption,
			captionMode: row.captionMode,
		});

		const items = itemsByBlock.get(row.blockId) ?? [];
		items.push({ image, caption, captionSource });
		itemsByBlock.set(row.blockId, items);
	}

	return itemsByBlock;
}

/**
 * Resolves `entity`-targeted link marks and button links, in the locale of the entity version they
 * appear in. Unpublished, deleted and page-less entities all resolve to nothing and stay
 * unannotated, so a renderer sees one "no href" case rather than three.
 */
async function annotateEntityLinks<T>(
	db: Database | Transaction,
	value: T,
	entityVersionId: string,
): Promise<T> {
	const ids = collectLinkTargetEntityIds(value);
	if (ids.size === 0) {
		return value;
	}

	const localeId = await getEntityVersionLocaleId(db, entityVersionId);
	const refs = await getEntityRefsByDocumentId(db, [...ids], localeId);

	const resolved = new Map(
		[...refs]
			.filter(([, ref]) => ref.href != null)
			.map(
				([id, ref]) =>
					[id, { href: ref.href!, label: ref.label, type: ref.type, locale: ref.locale }] as const,
			),
	);

	return annotateEntityLinkTargets(value, resolved);
}

/**
 * Resolves the authors of every `quoteBlock` node. Each comes out as
 *
 * - `{ kind: "person", entityId, name, entity, image }` — `entity` is the person's `EntityRef` (null
 *   once they are no longer published, in which case `name` falls back to the one stored when they
 *   were credited), `image` their portrait.
 * - `{ kind: "text", name, image }` — `image` is the picture the editor gave them, if any.
 *
 * Images are signed at avatar width: a byline shows faces, not illustrations.
 */
async function annotateQuoteAuthors<T>(
	db: Database | Transaction,
	value: T,
	entityVersionId: string,
): Promise<T> {
	const { entityIds, imageKeys } = collectQuoteAuthorReferences(value);
	if (entityIds.size === 0 && imageKeys.size === 0) {
		return value;
	}

	const ids = [...entityIds];
	// Names and portraits come from the person's version in the locale being read, like entity links.
	const localeId =
		entityIds.size > 0 ? await getEntityVersionLocaleId(db, entityVersionId) : undefined;
	const [refs, portraits, pictures] = await Promise.all([
		getEntityRefsByDocumentId(db, ids, localeId),
		getEntityImagesByDocumentId(db, ids, imageWidth.avatar, localeId),
		getImagesByAssetKey(db, [...imageKeys], imageWidth.avatar),
	]);

	return mapQuoteAuthors(value, (author) => {
		if (author.kind === "person") {
			const entity = refs.get(author.entityId) ?? null;

			return {
				kind: "person",
				entityId: author.entityId,
				name: entity?.label ?? author.name,
				entity,
				image: entity != null ? (portraits.get(author.entityId) ?? null) : null,
			};
		}

		return {
			kind: "text",
			name: author.name,
			image: author.imageKey != null ? (pictures.get(author.imageKey) ?? null) : null,
		};
	});
}

/** Images for the given asset keys, keyed by asset key. A key whose asset is gone has no entry. */
async function getImagesByAssetKey(
	db: Database | Transaction,
	keys: Array<string>,
	width: number,
): Promise<Map<string, Image>> {
	if (keys.length === 0) {
		return new Map();
	}

	const rows = await db
		.select({
			key: schema.assets.key,
			alt: schema.assets.alt,
			caption: schema.assets.caption,
			mimeType: schema.assets.mimeType,
			width: schema.assets.width,
			height: schema.assets.height,
			aspectRatio: schema.assets.aspectRatio,
			focalPointX: schema.assets.focalPointX,
			focalPointY: schema.assets.focalPointY,
			licenseName: schema.licenses.name,
			licenseUrl: schema.licenses.url,
		})
		.from(schema.assets)
		.leftJoin(schema.licenses, eq(schema.licenses.id, schema.assets.licenseId))
		.where(inArray(schema.assets.key, keys));

	return new Map(rows.map((row) => [row.key, generateImageUrl(toImageAsset(row), width)]));
}

/**
 * Resolves `asset`-targeted link marks anywhere in the given structure. A key whose asset has been
 * deleted stays unresolved — the link keeps no href, and renderers degrade to plain text rather
 * than emitting a dead download.
 */
async function annotateAssetLinks<T>(db: Database | Transaction, value: T): Promise<T> {
	const keys = collectLinkTargetAssetKeys(value);
	if (keys.size === 0) {
		return value;
	}

	const assets = await getLinkTargetAssets(db, keys);

	const resolved = new Map(
		[...assets].map(
			([key, asset]) =>
				[
					key,
					{
						url: getAssetDownloadUrl(key),
						filename: getDownloadFilename(asset),
						mimeType: asset.mimeType,
						size: asset.size,
					},
				] as const,
		),
	);

	return annotateLinkTargets(value, resolved);
}

/** The `<iframe title>` for an embed: its stored title, or a fallback when it has none. */
function getEmbedTitle(title: string | null, url: string, embedUrl: string): string {
	const trimmed = title?.trim();

	return trimmed != null && trimmed !== "" ? trimmed : getFallbackEmbedTitle(url, embedUrl);
}

/**
 * The accessible name for an embed whose stored title is empty, which only a row predating the
 * editor's required title field can be — a WordPress import whose source `<iframe>` carried
 * `title=""`.
 *
 * Deliberately not the url itself. A url is what a screen reader falls back to announcing when an
 * iframe has no accessible name at all, and it is the value axe's `frame-title` rule names as
 * unhelpful: spelled out, a path of ids and query params describes nothing. The host alone is the
 * part a listener can actually act on — it says who the content comes from, which is what decides
 * whether to engage with it — so it rides along with the short generic phrase that rule asks for.
 *
 * Two embeds from one provider still share a name, so a page carrying both would trip axe's
 * `frame-title-unique` best-practice rule. That is weaker than a url, and unreachable from anything
 * an editor can save today.
 */
function getFallbackEmbedTitle(url: string, embedUrl: string): string {
	// `getEmbedUrl` only rewrites a url it recognised as YouTube, so this is the one case where the
	// medium is known rather than guessed.
	const kind = embedUrl.startsWith("https://www.youtube-nocookie.com/embed/")
		? "Embedded video"
		: "Embedded content";

	// The host of the url as entered, never of `embedUrl`: a viewer told the content came from
	// `youtube-nocookie.com` would be told the name of a privacy proxy rather than of the provider.
	const host = getEmbedHostname(url);

	return host != null ? `${kind} from ${host}` : kind;
}

/** Mirrors `parseUrl` in `@/lib/embed-url`: a schemeless paste still has a host. */
function getEmbedHostname(url: string): string | null {
	for (const candidate of [url, `https://${url}`]) {
		try {
			return new URL(candidate).hostname.replace(/^www\./, "");
		} catch {
			continue;
		}
	}

	return null;
}

function normalizeRow(row: {
	blockType: string;
	calloutIntent: (typeof schema.calloutIntentsEnum)[number] | null;
	calloutTitle: string | null;
	richTextContent: unknown;
	embedUrl: string | null;
	embedTitle: string | null;
	embedCaption: JSONContent | null;
	imageCaption: JSONContent | null;
	imageCaptionMode: ImageCaptionMode | null;
	imageLayout: (typeof schema.imageLayoutEnum)[number] | null;
	imageKey: string | null;
	imageWidth: number | null;
	imageHeight: number | null;
	imageAspectRatio: number | null;
	imageFocalPointX: number | null;
	imageFocalPointY: number | null;
	imageMimeType: string | null;
	imageAlt: string | null;
	imageAssetCaption: JSONContent | null;
	imageLicenseName: string | null;
	imageLicenseUrl: string | null;
	dataLimit: number | null;
	dataType: string | null;
	heroTitle: string | null;
	heroEyebrow: string | null;
	heroImageKey: string | null;
	heroImageWidth: number | null;
	heroImageHeight: number | null;
	heroImageAspectRatio: number | null;
	heroImageFocalPointX: number | null;
	heroImageFocalPointY: number | null;
	heroImageMimeType: string | null;
	heroImageAlt: string | null;
	heroImageCaption: JSONContent | null;
	heroCaption: JSONContent | null;
	heroCaptionMode: ImageCaptionMode | null;
	heroLicenseName: string | null;
	heroLicenseUrl: string | null;
	heroCtas: unknown;
	accordionItemTitle: string | null;
	mediaTextSide: (typeof schema.mediaTextSideEnum)[number] | null;
	mediaTextContent: JSONContent | null;
	mediaTextCaption: JSONContent | null;
	mediaTextCaptionMode: ImageCaptionMode | null;
	mediaTextImageKey: string | null;
	mediaTextImageWidth: number | null;
	mediaTextImageHeight: number | null;
	mediaTextImageAspectRatio: number | null;
	mediaTextImageFocalPointX: number | null;
	mediaTextImageFocalPointY: number | null;
	mediaTextImageMimeType: string | null;
	mediaTextImageAlt: string | null;
	mediaTextImageCaption: JSONContent | null;
	mediaTextLicenseName: string | null;
	mediaTextLicenseUrl: string | null;
	galleryLayout: (typeof schema.galleryLayoutEnum)[number] | null;
	galleryCaption: JSONContent | null;
}): NormalizedBlock {
	switch (row.blockType) {
		case "callout": {
			// `blocks` is filled in by the nesting pass, once the children this block owns are known.
			return {
				type: "callout",
				intent: row.calloutIntent!,
				title: row.calloutTitle,
				blocks: [],
			};
		}
		case "rich_text": {
			return { type: "rich_text", content: row.richTextContent };
		}
		case "embed": {
			const embedUrl = getEmbedUrl(row.embedUrl!);

			return {
				type: "embed",
				url: row.embedUrl!,
				embedUrl,
				title: getEmbedTitle(row.embedTitle, row.embedUrl!, embedUrl),
				caption: row.embedCaption,
			};
		}
		case "image": {
			const layout = row.imageLayout ?? "default";
			// Floated images render at a constrained width; centred layouts (default/wide/full) keep
			// the full featured width so a breakout image stays sharp.
			const isFloated = layout === "float-start" || layout === "float-end";
			const assetImage = generateImageUrl(
				toImageAsset({
					key: row.imageKey!,
					alt: row.imageAlt,
					caption: row.imageAssetCaption,
					width: row.imageWidth,
					height: row.imageHeight,
					aspectRatio: row.imageAspectRatio,
					focalPointX: row.imageFocalPointX,
					focalPointY: row.imageFocalPointY,
					mimeType: row.imageMimeType!,
					licenseName: row.imageLicenseName,
					licenseUrl: row.imageLicenseUrl,
				}),
				isFloated ? imageWidth.preview : imageWidth.featured,
			);
			const { caption: _assetCaption, ...image } = assetImage;
			const captionMode =
				row.imageCaptionMode ?? (row.imageCaption != null ? "override" : "inherit");
			const { caption, source: captionSource } = resolveImageCaption({
				assetCaption: row.imageAssetCaption,
				blockCaption: row.imageCaption,
				captionMode,
			});

			return {
				type: "image",
				image,
				caption,
				captionSource,
				layout,
			};
		}
		case "data": {
			return {
				type: "data",
				dataType: row.dataType as (typeof schema.dataContentBlockTypesEnum)[number],
				limit: row.dataLimit,
			};
		}
		case "hero": {
			const assetImage = generateImageUrl(
				toImageAsset({
					key: row.heroImageKey,
					alt: row.heroImageAlt,
					caption: row.heroImageCaption,
					width: row.heroImageWidth,
					height: row.heroImageHeight,
					aspectRatio: row.heroImageAspectRatio,
					focalPointX: row.heroImageFocalPointX,
					focalPointY: row.heroImageFocalPointY,
					mimeType: row.heroImageMimeType!,
					licenseName: row.heroLicenseName,
					licenseUrl: row.heroLicenseUrl,
				}),
				imageWidth.featured,
			);
			/* The caption is resolved for the placement, so it is reported once next to the block
			   rather than a second time inside the image. */
			const image =
				assetImage != null ? (({ caption: _assetCaption, ...rest }) => rest)(assetImage) : null;
			const captionMode = row.heroCaptionMode ?? (row.heroCaption != null ? "override" : "inherit");
			const { caption, source: captionSource } = resolveImageCaption({
				assetCaption: row.heroImageCaption,
				blockCaption: row.heroCaption,
				captionMode,
			});

			return {
				type: "hero",
				title: row.heroTitle!,
				eyebrow: row.heroEyebrow,
				image,
				caption,
				captionSource,
				ctas: row.heroCtas as Array<{ label: string; url: string }> | null,
			};
		}
		// Panels are its children, attached by the nesting pass.
		case "accordion": {
			return { type: "accordion", items: [] };
		}
		// Folded into its accordion's `items` by that same pass; never reaches the payload.
		case "accordion_item": {
			return { type: "accordion_item" };
		}
		case "media_text": {
			const assetImage = generateImageUrl(
				toImageAsset({
					key: row.mediaTextImageKey!,
					alt: row.mediaTextImageAlt,
					caption: row.mediaTextImageCaption,
					width: row.mediaTextImageWidth,
					height: row.mediaTextImageHeight,
					aspectRatio: row.mediaTextImageAspectRatio,
					focalPointX: row.mediaTextImageFocalPointX,
					focalPointY: row.mediaTextImageFocalPointY,
					mimeType: row.mediaTextImageMimeType!,
					licenseName: row.mediaTextLicenseName,
					licenseUrl: row.mediaTextLicenseUrl,
				}),
				imageWidth.avatar,
			);
			const { caption: _assetCaption, ...image } = assetImage;
			const captionMode =
				row.mediaTextCaptionMode ?? (row.mediaTextCaption != null ? "override" : "inherit");
			const { caption, source: captionSource } = resolveImageCaption({
				assetCaption: row.mediaTextImageCaption,
				blockCaption: row.mediaTextCaption,
				captionMode,
			});

			return {
				type: "media_text",
				image,
				side: row.mediaTextSide!,
				content: row.mediaTextContent,
				caption,
				captionSource,
			};
		}
		case "gallery": {
			// Items are attached by `getGalleryItems` once every block is known, so one query serves the
			// whole entity rather than one per gallery.
			return {
				type: "gallery",
				layout: row.galleryLayout ?? "grid",
				caption: row.galleryCaption,
				items: [],
			};
		}
		default: {
			throw new Error(`Unknown content block type: ${row.blockType}`);
		}
	}
}
