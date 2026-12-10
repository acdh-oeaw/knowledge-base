/**
 * The values a richtext `diagram` node's `attrs.syntax` may hold: the language its `attrs.source`
 * is written in.
 *
 * Part of the stored content model, like the code block languages: the editor only ever stores one
 * of these, and the API documents the list from here, so a renderer knows every syntax it has to
 * draw. `graphviz` is DOT. How a diagram is drawn and styled is up to whoever presents it.
 */
export const diagramSyntaxes = ["graphviz"] as const;

export type DiagramSyntax = (typeof diagramSyntaxes)[number];

export function normalizeDiagramSyntax(value: unknown): DiagramSyntax {
	return diagramSyntaxes.includes(value as DiagramSyntax) ? (value as DiagramSyntax) : "graphviz";
}
