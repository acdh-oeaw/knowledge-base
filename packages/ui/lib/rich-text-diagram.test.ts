import { getSchema } from "@tiptap/core";
import { describe, expect, it } from "vitest";

import { toPlainText } from "@/lib/rich-text";
import { diagramNodeType } from "@/lib/rich-text-diagram-node";
import { createRichTextExtensions } from "@/lib/rich-text-editor";

const schema = getSchema(createRichTextExtensions());

describe("diagram", () => {
	it("is a block atom holding its source, not a drawing", () => {
		const type = schema.nodes[diagramNodeType]!;
		const node = type.create();

		expect(type.spec.atom).toBeTruthy();
		expect(type.spec.group).toBe("block");
		expect(node.attrs.syntax).toBe("graphviz");
		expect(node.attrs.source).toBe("");
		expect(node.attrs.alt).toBeNull();
		expect(node.attrs.caption).toBeNull();
	});

	it("carries its attributes in its markup", () => {
		const caption = {
			type: "doc",
			content: [{ type: "paragraph", content: [{ type: "text", text: "Flow" }] }],
		};
		const node = schema.nodes[diagramNodeType]!.create({
			syntax: "graphviz",
			source: "digraph { a -> b }",
			alt: "a points to b",
			caption,
		});
		const [tag, attrs] = schema.nodes[diagramNodeType]!.spec.toDOM!(node) as [
			string,
			Record<string, unknown>,
		];

		expect(tag).toBe("figure");
		expect(attrs["data-diagram"]).toBe("");
		expect(attrs["data-syntax"]).toBe("graphviz");
		expect(attrs["data-source"]).toBe("digraph { a -> b }");
		expect(attrs["data-alt"]).toBe("a points to b");
		expect(JSON.parse(attrs["data-caption"] as string)).toStrictEqual(caption);
	});

	it("is its alternative text and caption in plain text, never its source", () => {
		expect(
			toPlainText({
				type: "doc",
				content: [
					{ type: "paragraph", content: [{ type: "text", text: "Before." }] },
					{
						type: diagramNodeType,
						attrs: {
							syntax: "graphviz",
							source: "digraph { secret -> markup }",
							alt: "Two steps in order",
							caption: {
								type: "doc",
								content: [{ type: "paragraph", content: [{ type: "text", text: "The process." }] }],
							},
						},
					},
					{ type: "paragraph", content: [{ type: "text", text: "After." }] },
				],
			}),
		).toBe("Before.\n\nTwo steps in order\n\nThe process.\n\nAfter.");
	});
});
