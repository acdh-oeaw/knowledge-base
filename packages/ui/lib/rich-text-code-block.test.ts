import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";

import { toPlainText } from "@/lib/rich-text";
import {
	CodeBlockLanguageNormalizer,
	codeBlockLanguages,
	normalizeCodeBlockLanguage,
} from "@/lib/rich-text-code-block";
import { createRichTextExtensions } from "@/lib/rich-text-editor";

const schema = getSchema(createRichTextExtensions());

describe("normalizeCodeBlockLanguage", () => {
	it("keeps a language from the list", () => {
		for (const { id } of codeBlockLanguages) {
			expect(normalizeCodeBlockLanguage(id)).toBe(id);
		}
	});

	it("maps the names a fence, a class or an editor uses onto the list", () => {
		expect(normalizeCodeBlockLanguage("py")).toBe("python");
		expect(normalizeCodeBlockLanguage("JS")).toBe("javascript");
		expect(normalizeCodeBlockLanguage("typescriptreact")).toBe("typescript");
		expect(normalizeCodeBlockLanguage("ttl")).toBe("turtle");
		expect(normalizeCodeBlockLanguage("tei")).toBe("xml");
		expect(normalizeCodeBlockLanguage(" yml ")).toBe("yaml");
	});

	it("makes anything else plain text", () => {
		expect(normalizeCodeBlockLanguage("rust")).toBeNull();
		expect(normalizeCodeBlockLanguage("")).toBeNull();
		expect(normalizeCodeBlockLanguage(null)).toBeNull();
		expect(normalizeCodeBlockLanguage(42)).toBeNull();
	});
});

describe("code block", () => {
	it("keeps the starter kit's node: code, plain text, no language by default", () => {
		const type = schema.nodes.codeBlock!;

		expect(type.spec.code).toBeTruthy();
		expect(type.spec.marks).toBe("");
		expect(type.create().attrs.language).toBeNull();
	});

	it("renders the language as the class a highlighter reads", () => {
		const node = schema.nodes.codeBlock!.create({ language: "python" }, schema.text("print(1)"));
		const dom = schema.nodes.codeBlock!.spec.toDOM!(node) as [
			string,
			Record<string, unknown>,
			[string, Record<string, unknown>, number],
		];

		expect(dom[0]).toBe("pre");
		expect(dom[2][0]).toBe("code");
		expect(dom[2][1]).toStrictEqual({ class: "language-python" });
	});

	it("normalizes the language of a block as it arrives", () => {
		const state = EditorState.create({ schema, plugins: [CodeBlockLanguageNormalizer] });
		const block = schema.nodes.codeBlock!.create({ language: "py" }, schema.text("x = 1"));
		const unknown = schema.nodes.codeBlock!.create({ language: "rust" }, schema.text("let x;"));

		const { state: next } = state.applyTransaction(
			state.tr.replaceWith(0, state.doc.content.size, [block, unknown]),
		);

		expect(next.doc.child(0).attrs.language).toBe("python");
		expect(next.doc.child(1).attrs.language).toBeNull();
	});

	it("is its own block in plain text", () => {
		expect(
			toPlainText({
				type: "doc",
				content: [
					{ type: "paragraph", content: [{ type: "text", text: "Run:" }] },
					{
						type: "codeBlock",
						attrs: { language: "bash" },
						content: [{ type: "text", text: "pnpm install" }],
					},
				],
			}),
		).toBe("Run:\n\npnpm install");
	});
});
