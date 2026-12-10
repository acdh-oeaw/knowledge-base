import { describe, expect, it } from "vitest";

import { renderDiagram, sanitizeDiagramSvg } from "./index";

describe("renderDiagram", () => {
	it("draws graphviz source as svg markup", async () => {
		const result = await renderDiagram("graphviz", "digraph { a -> b }");

		expect(result.status).toBe("success");
		const svg = result.status === "success" ? result.svg : "";
		expect(svg).toMatch(/^<svg[^>]*viewBox="[^"]+"/);
		expect(svg).toContain("<polygon");
		expect(svg).toContain("<path");
		expect(svg).toContain(">a</text>");
	});

	it("draws in the current colour on no sheet, keeping colours the author chose", async () => {
		const result = await renderDiagram("graphviz", 'digraph { a -> b [color="#c2410c"] }');
		const svg = result.status === "success" ? result.svg : "";

		expect(svg).not.toMatch(/(fill|stroke)="(black|white)"/);
		expect(svg).toContain('stroke="currentColor"');
		expect(svg).toContain('stroke="#c2410c"');
		expect(svg).toContain('font-family="Helvetica,Arial,sans-serif"');
	});

	it("drops links, images and comments", async () => {
		const result = await renderDiagram(
			"graphviz",
			'digraph { a [URL="javascript:alert(1)", tooltip="x"]; b [href="https://example.org"] }',
		);
		const svg = result.status === "success" ? result.svg : "";

		expect(svg).not.toContain("<a");
		expect(svg).not.toContain("href");
		expect(svg).not.toContain("javascript:");
		expect(svg).not.toContain("<!--");
		expect(svg).toContain(">a</text>");
	});

	it("explains a syntax error instead of throwing", async () => {
		const result = await renderDiagram("graphviz", "digraph { a -> ");

		expect(result.status).toBe("failure");
		expect(result.status === "failure" ? result.message : "").toMatch(/syntax error/i);
	});

	it("does not draw an empty source", async () => {
		expect((await renderDiagram("graphviz", "  ")).status).toBe("failure");
	});
});

describe("sanitizeDiagramSvg", () => {
	it("removes anything that could run or load something", () => {
		const svg = sanitizeDiagramSvg(
			'<svg viewBox="0 0 10 10" onload="x()"><script>x()</script><foreignObject><div>x</div></foreignObject><image href="https://example.org/x.png"/><g style="background:url(https://example.org)"><rect fill="url(#l_1)" width="1" height="1"/><rect fill="url(https://example.org/x)" width="1" height="1"/></g></svg>',
		);

		expect(svg).toBe(
			'<svg viewBox="0 0 10 10"><g><rect fill="url(#l_1)" width="1" height="1"></rect><rect width="1" height="1"></rect></g></svg>',
		);
	});

	it("gives up on markup that is not an svg", () => {
		expect(sanitizeDiagramSvg("<div>no</div>")).toBeNull();
	});
});
