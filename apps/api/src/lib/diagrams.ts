import { type DiagramSyntax, normalizeDiagramSyntax } from "@dariah-eric/database/diagram-syntaxes";
import type { DiagramStructure } from "@dariah-eric/diagrams";

const diagramNodeType = "diagram";

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object";
}

function isDiagram(node: Record<string, unknown>): node is { attrs: Record<string, unknown> } {
	return node.type === diagramNodeType && isRecord(node.attrs);
}

/** Whether any value in `input` is a diagram node — stopping at the first, since most hold none. */
function containsDiagram(input: unknown): boolean {
	if (Array.isArray(input)) {
		return input.some(containsDiagram);
	}

	if (!isRecord(input)) {
		return false;
	}

	return isDiagram(input) || Object.values(input).some(containsDiagram);
}

function drawingKey(syntax: DiagramSyntax, source: string): string {
	return `${syntax}\u0000${source}`;
}

/** A diagram's sanitized SVG markup and its structure as text. */
interface Drawing {
	svg: string;
	structure: DiagramStructure;
}

/** How many drawings are kept. A drawing is a few kilobytes; the source is its whole identity. */
const maxCachedDrawings = 500;

/** Drawings by syntax and source, oldest first. Promises, so concurrent requests draw once. */
const drawings = new Map<string, Promise<Drawing | null>>();

/**
 * A diagram's drawing, or `null` where its source does not draw. Rejects if the renderer itself
 * fails.
 *
 * The renderer — and with it Graphviz's WebAssembly — is imported on the first diagram only, so a
 * route whose content holds none never loads it.
 */
function draw(syntax: DiagramSyntax, source: string): Promise<Drawing | null> {
	const key = drawingKey(syntax, source);
	const cached = drawings.get(key);

	if (cached != null) {
		// Most recently used last, so eviction below takes the least recently used.
		drawings.delete(key);
		drawings.set(key, cached);
		return cached;
	}

	const drawing = import("@dariah-eric/diagrams")
		.then(({ renderDiagram }) => renderDiagram(syntax, source))
		.then((result) =>
			result.status === "success" ? { svg: result.svg, structure: result.structure } : null,
		)
		.catch((error: unknown) => {
			// A source that does not draw is a result (`null`, above), not an error: this is the renderer
			// itself failing to load or run. Forget it, so the next request tries again, and let the
			// request fail where the app's error handler logs it rather than quietly dropping drawings.
			drawings.delete(key);
			throw error;
		});

	drawings.set(key, drawing);

	if (drawings.size > maxCachedDrawings) {
		const oldest = drawings.keys().next().value;
		if (oldest != null) {
			drawings.delete(oldest);
		}
	}

	return drawing;
}

/**
 * A copy of `input` with every diagram node carrying its drawing in `attrs.svg` — sanitized SVG
 * markup — and what it shows as text in `attrs.structure`, both `null` where the source does not
 * draw, so a consumer inserts the drawing rather than drawing Graphviz itself, and can offer a text
 * version of it.
 *
 * Like a footnote's number, the drawing is derived at read time and never stored: the document
 * holds the source, which stays the one thing an author edits.
 *
 * Returns `input` itself, untouched and without loading anything, when it holds no diagram.
 */
export async function annotateDiagrams<T>(input: T): Promise<T> {
	if (!containsDiagram(input)) {
		return input;
	}

	const pending = new Map<string, Promise<Drawing | null>>();

	function collect(node: unknown) {
		if (Array.isArray(node)) {
			node.forEach(collect);
			return;
		}

		if (!isRecord(node)) {
			return;
		}

		if (isDiagram(node)) {
			const syntax = normalizeDiagramSyntax(node.attrs.syntax);
			const source = typeof node.attrs.source === "string" ? node.attrs.source : "";
			pending.set(drawingKey(syntax, source), draw(syntax, source));
		}

		Object.values(node).forEach(collect);
	}

	collect(input);

	const drawn = new Map(
		await Promise.all([...pending].map(async ([key, drawing]) => [key, await drawing] as const)),
	);

	function annotate(node: unknown): unknown {
		if (Array.isArray(node)) {
			return node.map(annotate);
		}

		if (!isRecord(node)) {
			return node;
		}

		if (isDiagram(node)) {
			const syntax = normalizeDiagramSyntax(node.attrs.syntax);
			const source = typeof node.attrs.source === "string" ? node.attrs.source : "";
			const drawing = drawn.get(drawingKey(syntax, source)) ?? null;
			return {
				...node,
				attrs: {
					...node.attrs,
					svg: drawing?.svg ?? null,
					structure: drawing?.structure ?? null,
				},
			};
		}

		return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, annotate(value)]));
	}

	return annotate(input) as T;
}
