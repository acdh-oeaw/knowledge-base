import { describe, expect, it } from "vitest";

import { annotateDiagrams } from "@/lib/diagrams";

function diagram(source: string) {
	return { type: "diagram", attrs: { syntax: "graphviz", source, alt: "A graph", caption: null } };
}

describe("annotateDiagrams", () => {
	it("hands back content without a diagram untouched", async () => {
		const fields = {
			content: [{ type: "rich_text", content: { type: "doc", content: [{ type: "paragraph" }] } }],
		};

		await expect(annotateDiagrams(fields)).resolves.toBe(fields);
	});

	it("attaches each diagram's drawing, wherever it is nested", async () => {
		const fields = {
			content: [
				{
					type: "callout",
					blocks: [
						{
							type: "rich_text",
							content: { type: "doc", content: [diagram("digraph { a -> b }")] },
						},
					],
				},
			],
		};

		const annotated = await annotateDiagrams(fields);
		const node = annotated.content[0]!.blocks[0]!.content.content[0]!;

		expect((node.attrs as { svg?: unknown }).svg).toMatch(/^<svg/);
		expect((node.attrs as { structure?: unknown }).structure).toEqual({
			title: null,
			isDirected: true,
			nodes: ["a", "b"],
			edges: [{ from: "a", to: "b", label: null }],
			groups: [],
		});
		expect(node.attrs.source).toBe("digraph { a -> b }");
		// The input is not changed: the drawing is derived, never written back.
		expect("svg" in fields.content[0]!.blocks[0]!.content.content[0]!.attrs).toBeFalsy();
	});

	it("attaches null drawing and structure where the source does not draw", async () => {
		const annotated = await annotateDiagrams({
			type: "doc",
			content: [diagram("digraph { a -> ")],
		});

		expect((annotated.content[0]!.attrs as { svg?: unknown }).svg).toBeNull();
		expect((annotated.content[0]!.attrs as { structure?: unknown }).structure).toBeNull();
	});
});
