import type { DiagramSyntax } from "@dariah-eric/database/diagram-syntaxes";
import type { Viz } from "@viz-js/viz";
import type { Element, ElementContent, Root } from "hast";
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";

import { type DiagramStructure, readDiagramStructure } from "./structure";

export type { DiagramStructure } from "./structure";

export type DiagramRenderResult =
	| { status: "success"; svg: string; structure: DiagramStructure }
	| { status: "failure"; message: string };

/**
 * Defaults every graph starts from, which its own source can override. A sans-serif face instead of
 * Graphviz's Times, from the names its text-width estimates know, so labels fit their shapes.
 */
const fontname = "Helvetica,Arial,sans-serif";

let vizLoading: Promise<Viz> | null = null;

/**
 * Graphviz, compiled to WebAssembly and inlined into a 1 MB module. Imported on first use only, so
 * nothing pays for it — no page, no API route — until a diagram is actually drawn.
 */
function loadViz(): Promise<Viz> {
	vizLoading ??= import("@viz-js/viz").then(({ instance }) => instance());

	return vizLoading;
}

/**
 * Every element Graphviz's SVG output draws with. Anything else is dropped with its contents —
 * including the `title` Graphviz gives the graph and every node and edge, which holds their ids in
 * the source (`a`, `a->b`) and would show as a tooltip on hover: the drawing is named as a whole by
 * its alt, and described by its structure.
 */
const allowedElements = new Set([
	"circle",
	"defs",
	"ellipse",
	"g",
	"line",
	"linearGradient",
	"path",
	"polygon",
	"polyline",
	"radialGradient",
	"rect",
	"stop",
	"svg",
	"text",
	"tspan",
]);

/** Links are kept for their contents: a diagram is a picture, not navigation. */
const unwrappedElements = new Set(["a"]);

const black = new Set(["black", "#000000", "#000"]);

/**
 * Whether a property could run or load something: an event handler, a link, inline style (which can
 * `url()` anything), or a value pointing anywhere but at a gradient defined in the same drawing.
 */
function isUnsafeProperty(name: string, value: unknown): boolean {
	if (/^on/i.test(name) || name.startsWith("xLink") || name === "href" || name === "style") {
		return true;
	}

	const text = String(value).toLowerCase();

	return text.includes("javascript:") || (text.includes("url(") && !/^url\(#[\w-]+\)$/.test(text));
}

function cleanElement(element: Element): Array<ElementContent> {
	if (unwrappedElements.has(element.tagName)) {
		return cleanChildren(element.children);
	}

	if (!allowedElements.has(element.tagName)) {
		return [];
	}

	const properties: Element["properties"] = {};

	for (const [name, value] of Object.entries(element.properties)) {
		if (isUnsafeProperty(name, value)) {
			continue;
		}

		properties[name] =
			(name === "fill" || name === "stroke") &&
			typeof value === "string" &&
			black.has(value.toLowerCase())
				? "currentColor"
				: value;
	}

	if (element.tagName === "text" && properties.fill == null) {
		properties.fill = "currentColor";
	}

	return [{ ...element, properties, children: cleanChildren(element.children) }];
}

function cleanChildren(children: Array<ElementContent>): Array<ElementContent> {
	return children.flatMap((child) => {
		if (child.type === "element") {
			return cleanElement(child);
		}

		// Text stays; comments (Graphviz marks every node and edge with one) go.
		return child.type === "text" ? [child] : [];
	});
}

/** Removes the white sheet Graphviz paints behind a graph: the first shape of its own group. */
function removeSheet(svg: Element): void {
	const graph = svg.children.find(
		(child): child is Element =>
			child.type === "element" &&
			child.tagName === "g" &&
			Array.isArray(child.properties.className) &&
			child.properties.className.includes("graph"),
	);
	const sheet = graph?.children.find(
		(child): child is Element => child.type === "element" && child.tagName === "polygon",
	);

	if (sheet != null && String(sheet.properties.fill).toLowerCase() === "white") {
		sheet.properties.fill = "none";
		sheet.properties.stroke = "none";
	}
}

/**
 * Makes Graphviz's SVG safe to insert into a page and lets it follow the page's colours.
 *
 * Safe: the source is authored text, and DOT can attach a link (`URL`, `href`) or an image to any
 * shape. Only the elements Graphviz draws with are kept, links are unwrapped, and no property that
 * could run or load something survives.
 *
 * Colours: Graphviz draws in black on a white sheet. The sheet is removed and black becomes
 * `currentColor`, so a diagram reads in any colour scheme; colours an author chose are kept.
 *
 * Runs on a syntax tree rather than a DOM, so the API can draw diagrams on the server exactly as
 * the editor does in the browser.
 */
export function sanitizeDiagramSvg(svg: string): string | null {
	const tree: Root = fromHtml(svg, { fragment: true, space: "svg" });
	const root = tree.children.find(
		(child): child is Element => child.type === "element" && child.tagName === "svg",
	);

	if (root == null) {
		return null;
	}

	const [cleaned] = cleanElement(root);

	if (cleaned?.type !== "element") {
		return null;
	}

	removeSheet(cleaned);

	return toHtml(cleaned, { space: "svg" });
}

async function renderGraphviz(source: string): Promise<DiagramRenderResult> {
	const viz = await loadViz();
	// One layout for both: the drawing, and the structure read from the same positions and text.
	const result = viz.renderFormats(source, ["svg", "json"], {
		edgeAttributes: { fontname },
		graphAttributes: { fontname },
		nodeAttributes: { fontname },
	});

	if (result.status === "failure") {
		const message = result.errors
			.filter((error) => error.level !== "warning")
			.map((error) => error.message.trim())
			.join("\n");

		return { status: "failure", message: message || "The diagram could not be drawn." };
	}

	const svg = sanitizeDiagramSvg(result.output.svg!);

	return svg != null
		? { status: "success", svg, structure: readDiagramStructure(result.output.json!) }
		: { status: "failure", message: "The diagram could not be drawn." };
}

/** One renderer per syntax, so a syntax added to the stored list fails the build until it is drawn. */
const renderers: Record<DiagramSyntax, (source: string) => Promise<DiagramRenderResult>> = {
	graphviz: renderGraphviz,
};

/**
 * Draws a diagram's source as sanitized SVG markup, with its structure as text, or explains why it
 * could not.
 *
 * Never throws for bad input: a syntax error is an ordinary result — shown to an author while they
 * type, and a missing drawing to everyone else.
 */
export async function renderDiagram(
	syntax: DiagramSyntax,
	source: string,
): Promise<DiagramRenderResult> {
	if (source.trim() === "") {
		return { status: "failure", message: "The diagram has no source yet." };
	}

	return renderers[syntax](source);
}
