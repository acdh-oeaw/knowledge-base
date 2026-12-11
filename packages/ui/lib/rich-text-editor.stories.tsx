import type { Meta, StoryObj } from "@storybook/react-vite";
import type { JSONContent } from "@tiptap/core";
import { expect, fn, waitFor, within } from "storybook/test";

import { RichTextEditor, RichTextRenderer } from "./rich-text-editor";

const sampleContent: JSONContent = {
	type: "doc",
	content: [
		{
			type: "heading",
			attrs: { level: 1 },
			content: [{ type: "text", text: "Rich text editor" }],
		},
		{
			type: "paragraph",
			content: [
				{ type: "text", text: "This editor supports " },
				{ type: "text", marks: [{ type: "bold" }], text: "bold" },
				{ type: "text", text: ", " },
				{ type: "text", marks: [{ type: "italic" }], text: "italic" },
				{ type: "text", text: ", and " },
				{ type: "text", marks: [{ type: "code" }], text: "inline code" },
				{ type: "text", text: "." },
			],
		},
		{
			type: "heading",
			attrs: { level: 2 },
			content: [{ type: "text", text: "Lists" }],
		},
		{
			type: "bulletList",
			content: [
				{
					type: "listItem",
					content: [{ type: "paragraph", content: [{ type: "text", text: "Bullet item one" }] }],
				},
				{
					type: "listItem",
					content: [{ type: "paragraph", content: [{ type: "text", text: "Bullet item two" }] }],
				},
			],
		},
		{
			type: "orderedList",
			attrs: { start: 1 },
			content: [
				{
					type: "listItem",
					content: [{ type: "paragraph", content: [{ type: "text", text: "Ordered item one" }] }],
				},
				{
					type: "listItem",
					content: [{ type: "paragraph", content: [{ type: "text", text: "Ordered item two" }] }],
				},
			],
		},
		{
			type: "blockquote",
			content: [
				{
					type: "paragraph",
					content: [{ type: "text", text: "A blockquote for emphasis." }],
				},
			],
		},
	],
};

function note(text: string): JSONContent {
	return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

const footnoteContent: JSONContent = {
	type: "doc",
	content: [
		{
			type: "paragraph",
			content: [
				{ type: "text", text: "The hackathon has been running yearly since 2015" },
				{
					type: "footnote",
					attrs: {
						content: note("In the year 2020 the hackathon was not organised due to the pandemic."),
					},
				},
				{ type: "text", text: ", and has been discussed in articles" },
				{
					type: "footnote",
					attrs: {
						content: note(
							"Tolonen, Mikko. 2019. Teaching Digital Humanities at the University of Helsinki. EuropeNow.",
						),
					},
				},
				{ type: "text", text: "." },
			],
		},
	],
};

function cell(type: "tableCell" | "tableHeader", text: string): JSONContent {
	return { type, content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

const tableContent: JSONContent = {
	type: "doc",
	content: [
		{
			type: "table",
			attrs: {
				caption: {
					type: "doc",
					content: [
						{
							type: "paragraph",
							content: [
								{ type: "text", text: "Table 1: ", marks: [{ type: "bold" }] },
								{ type: "text", text: "hackathon participants per year" },
							],
						},
					],
				},
			},
			content: [
				{
					type: "tableRow",
					content: [cell("tableHeader", "Year"), cell("tableHeader", "Participants")],
				},
				{
					type: "tableRow",
					content: [cell("tableCell", "2015"), cell("tableCell", "42")],
				},
				{
					type: "tableRow",
					content: [cell("tableCell", "2016"), cell("tableCell", "58")],
				},
			],
		},
	],
};

const meta = {
	title: "Components/RichTextEditor",
	component: RichTextEditor,
	tags: ["autodocs"],
	argTypes: {
		isEditable: { control: "boolean" },
	},
	args: {
		// oxlint-disable-next-line typescript/strict-void-return
		onChange: fn(),
	},
} satisfies Meta<typeof RichTextEditor>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * One document holding every block the schema marks `draggable`, each with enough attributes to
 * render in its resting state rather than with its settings panel open. Used by
 * {@link DraggableBlocks}.
 *
 * The image URL is an inline SVG data URI so the story needs no network and no storage: what is
 * being asserted is the node view's drag wiring, not that a real asset loads.
 */
const placeholderImageUrl =
	"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='4' height='3'/>";

const draggableBlocksContent: JSONContent = {
	type: "doc",
	content: [
		{ type: "paragraph", content: [{ type: "text", text: "Prose before the blocks." }] },
		{
			type: "assetImage",
			attrs: {
				imageKey: "images/example.jpg",
				imageUrl: placeholderImageUrl,
				alt: "An example image",
				captionMode: "inherit",
				layout: "default",
			},
		},
		{
			type: "embedBlock",
			attrs: {
				url: "https://www.youtube.com/watch?v=abc123",
				title: "Recording of the session",
				caption: null,
			},
		},
		{
			type: "galleryBlock",
			attrs: {
				layout: "grid",
				caption: null,
				items: [
					{
						imageKey: "images/one.jpg",
						imageUrl: placeholderImageUrl,
						alt: "First",
						captionMode: "inherit",
					},
				],
			},
		},
		{
			type: "calloutBlock",
			attrs: { intent: "info", title: "Take care" },
			content: [{ type: "paragraph", content: [{ type: "text", text: "A callout body." }] }],
		},
		{
			type: "quoteBlock",
			attrs: {
				authors: [
					{
						kind: "person",
						entityId: "00000000-0000-0000-0000-000000000001",
						name: "Ada Lovelace",
					},
					{ kind: "text", name: "Charles Babbage" },
				],
				description: {
					type: "doc",
					content: [
						{ type: "paragraph", content: [{ type: "text", text: "Analytical Engine team" }] },
					],
				},
			},
			content: [{ type: "paragraph", content: [{ type: "text", text: "A quotation." }] }],
		},
		{
			type: "mediaTextBlock",
			attrs: {
				imageKey: "images/ada.jpg",
				imageUrl: placeholderImageUrl,
				alt: "Ada Lovelace",
				captionMode: "inherit",
				side: "start",
			},
			content: [{ type: "paragraph", content: [{ type: "text", text: "A short biography." }] }],
		},
		{
			type: "accordionBlock",
			content: [
				{
					type: "accordionItem",
					attrs: { title: "A question" },
					content: [{ type: "paragraph", content: [{ type: "text", text: "An answer." }] }],
				},
			],
		},
	],
};

export const Default: Story = {
	args: {},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
};

export const WithContent: Story = {
	args: {
		content: sampleContent,
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
};

/**
 * The optional blocks are opt-in by name. Nothing else is wired up here — each one inserts itself
 * and its node view opens whatever panel it needs, so the insert menu and the slash menu both offer
 * them without the surrounding form contributing a button.
 */
export const WithOptionalBlocks: Story = {
	args: {
		content: sampleContent,
		blocks: ["embed", "callout", "quote", "leadIn", "mediaText", "buttonLink"],
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
};

/**
 * Footnote markers show only their number — counted from their place in the text, never stored — so
 * the notes themselves are listed under the editor for proof-reading. Clicking a marker opens its
 * note.
 */
export const WithFootnotes: Story = {
	args: {
		content: footnoteContent,
		blocks: ["footnote"],
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
};

const codeBlockContent: JSONContent = {
	type: "doc",
	content: [
		{ type: "paragraph", content: [{ type: "text", text: "Query the triple store:" }] },
		{
			type: "codeBlock",
			attrs: { language: "python" },
			content: [
				{
					type: "text",
					text: 'from SPARQLWrapper import SPARQLWrapper, JSON\n\n# Ask for the first ten labels.\nsparql = SPARQLWrapper("https://example.org/sparql")\nsparql.setReturnFormat(JSON)\nprint(sparql.query().convert()["results"]["bindings"][:10])',
				},
			],
		},
		{ type: "paragraph", content: [{ type: "text", text: "The query itself:" }] },
		{
			type: "codeBlock",
			attrs: { language: "sparql" },
			content: [
				{
					type: "text",
					text: 'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n\nSELECT ?item ?label WHERE {\n  ?item rdfs:label ?label .\n  FILTER(lang(?label) = "en")\n}\nLIMIT 10',
				},
			],
		},
		{ type: "paragraph", content: [{ type: "text", text: "A TEI header:" }] },
		{
			type: "codeBlock",
			attrs: { language: "xml" },
			content: [
				{
					type: "text",
					text: '<teiHeader>\n  <fileDesc>\n    <titleStmt><title type="main">Letters</title></titleStmt>\n  </fileDesc>\n</teiHeader>',
				},
			],
		},
		{ type: "paragraph", content: [{ type: "text", text: "Plain text stays uncoloured:" }] },
		{
			type: "codeBlock",
			attrs: { language: null },
			content: [{ type: "text", text: "Not code, just preformatted text." }],
		},
	],
};

/**
 * Code blocks carry a language, picked from the label in the block's corner; the highlighting
 * (Shiki, loaded on first use) is never stored. Typing ` ```py ` and a space also makes one, with
 * the language normalised to `python`.
 */
export const WithCodeBlocks: Story = {
	args: {
		content: codeBlockContent,
		blocks: ["codeBlock"],
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
	async play({ canvasElement }) {
		const canvas = within(canvasElement);

		await expect(await canvas.findByRole("group", { name: "Code block: Python" })).toBeVisible();
		await expect(canvas.getByRole("group", { name: "Code block: XML / TEI" })).toBeVisible();
		await expect(canvas.getByRole("group", { name: "Code block: Plain text" })).toBeVisible();
		// Shiki and each grammar load on first use, so the tokens arrive a moment after the text.
		for (const language of ["python", "sparql", "xml"]) {
			await waitFor(
				async () => {
					await expect(
						canvasElement.querySelector(`.language-${language} span.shiki`),
					).not.toBeNull();
				},
				{ timeout: 5000 },
			);
		}
	},
};

const diagramContent: JSONContent = {
	type: "doc",
	content: [
		{ type: "paragraph", content: [{ type: "text", text: "How a record moves through review:" }] },
		{
			type: "diagram",
			attrs: {
				syntax: "graphviz",
				source:
					'digraph {\n  rankdir=LR\n  node [shape=box]\n  draft -> review -> published\n  review -> draft [label="changes", color="#c2410c"]\n  published [URL="javascript:alert(1)"]\n}',
				alt: "A record goes from draft to review to published, or back to draft with changes.",
				caption: {
					type: "doc",
					content: [{ type: "paragraph", content: [{ type: "text", text: "The review cycle." }] }],
				},
			},
		},
	],
};

/**
 * A diagram is stored as Graphviz source and drawn in the browser; double-click it, or use the
 * pencil, to edit the source with a live preview. Links in the source are stripped, and black is
 * drawn in the current text colour so the diagram reads in both colour schemes. Below the drawing,
 * its text version lists the connections, as readers get it.
 */
export const WithDiagrams: Story = {
	args: {
		content: diagramContent,
		blocks: ["diagram"],
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
	async play({ canvasElement }) {
		const canvas = within(canvasElement);
		const drawing = canvas.getByRole("img", { name: /^A record goes from draft/ });

		// Graphviz loads on first use, so the drawing arrives a moment after the block.
		await waitFor(
			async () => {
				await expect(drawing.querySelector("svg")).not.toBeNull();
			},
			{ timeout: 10_000 },
		);

		const svg = drawing.querySelector("svg")!;
		await expect(svg.querySelector("a")).toBeNull();
		await expect(svg.querySelector("[href], [*|href]")).toBeNull();
		await expect(svg.querySelector('[stroke="black"], [fill="black"]')).toBeNull();
		await expect(svg.querySelector('[stroke="#c2410c"]')).not.toBeNull();
		// No tooltips with the source's ids.
		await expect(svg.querySelector("title")).toBeNull();
		await expect(canvas.getByText("The review cycle.")).toBeVisible();

		// The text version lists the connections, with the labels drawn on them.
		await expect(canvas.getByText("Text version")).toBeVisible();
		const connections = canvas
			.getAllByRole("listitem", { hidden: true })
			.map((item) => item.textContent);
		await expect(connections).toEqual([
			"draft →to review",
			"review →to published",
			"review →to draft: changes",
		]);
	},
};

/**
 * A quote with attribution: the quoted text is typed in place, and the byline — authors in order,
 * and a description of who they are — is set from the quote's panel. A host that supplies a person
 * picker also offers "Add person", which credits an entry in the knowledge base by reference.
 */
const onQuoteChange = fn<(content: JSONContent) => void>();

export const WithQuote: Story = {
	args: {
		blocks: ["quote"],
		content: {
			type: "doc",
			content: [
				{
					type: "quoteBlock",
					attrs: { authors: [], description: null },
					content: [
						{ type: "paragraph", content: [{ type: "text", text: "Collaboration is key." }] },
					],
				},
			],
		},
		onChange: onQuoteChange,
	},
	async play({ canvas, userEvent }) {
		const quote = canvas.getByRole("group", { name: "Quote block" });

		await userEvent.click(within(quote).getByRole("button", { name: "Add attribution" }));

		const nameInput = within(quote).getByLabelText("Add a name");
		await userEvent.type(nameInput, "Ada Lovelace{Enter}");
		await userEvent.type(nameInput, "Charles Babbage");
		await userEvent.click(within(quote).getByRole("button", { name: "Add" }));

		// Order is the author's to set: the second name moves ahead of the first.
		await userEvent.click(within(quote).getByRole("button", { name: "Move Charles Babbage up" }));
		await userEvent.click(within(quote).getByRole("button", { name: "Apply" }));

		await expect(quote.querySelector("figcaption")).toHaveTextContent(
			"Charles Babbage and Ada Lovelace",
		);
		const [lastDocument] = onQuoteChange.mock.lastCall!;
		await expect(lastDocument.content?.[0]?.attrs).toEqual({
			authors: [
				{ kind: "text", name: "Charles Babbage" },
				{ kind: "text", name: "Ada Lovelace" },
			],
			description: null,
		});
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
};

/**
 * A table's caption is stored on the table rather than in it — `prosemirror-tables` reads a table's
 * children as its rows — and assembled into a real `<caption>` element by this node view and by the
 * read paths, so a screen reader announces it as the table's name. It takes the same formatting the
 * image captions do: bold, italic, links and, where the field offers them, footnotes.
 */
export const WithTableCaption: Story = {
	args: {
		content: tableContent,
	},
	async play({ canvas }) {
		const table = canvas.getByRole("table");

		// The caption has to be the table's first child to name it, and the row group is appended by
		// the node view renderer itself — so the order is worth asserting rather than assuming.
		await expect(table.firstElementChild?.tagName).toBe("CAPTION");
		await expect(table).toHaveAccessibleName("Table 1: hackathon participants per year");
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
};

export const ReadOnly: Story = {
	args: {
		content: sampleContent,
		isEditable: false,
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
};

export const Renderer: Story = {
	args: {
		content: sampleContent,
	},
	render({ content }) {
		return (
			<div className="inline-160">
				<RichTextRenderer content={content!} />
			</div>
		);
	},
};

/**
 * Every node the schema marks `draggable` must actually carry the attribute the browser needs.
 *
 * ProseMirror sets `draggable` on a node's DOM only when the node has no content hole, so the seven
 * draggable blocks are served by two different mechanisms: `BlockNodeSurface` for the atoms, and
 * `useContainerDraggable` for the four that hold content. Miss either and the browser fires no
 * `dragstart`, tiptap's `data-drag-handle` handling never runs, and the block simply cannot be
 * moved — which is how `mediaTextBlock` went a long time without being draggable at all.
 *
 * The check is per block rather than a count, so a failure names the one that regressed, and it
 * walks up from a stable element inside each block rather than asserting where the attribute sits —
 * the two mechanisms put it in the same place, but that is ProseMirror's business, not this
 * test's.
 *
 * Every block here is given enough attributes to render in its resting state: a block whose
 * settings panel opens on mount is deliberately _not_ draggable while the author is filling in the
 * form.
 */
export const DraggableBlocks: Story = {
	/**
	 * Reported, not enforced. Every story in this file trips the same three findings, and all three
	 * belong to the editor rather than to any block here: the `textbox` root carries an
	 * `aria-expanded` that role does not allow and has no accessible name of its own, and two toolbar
	 * controls miss the contrast threshold. Failing this story on them would tie a drag regression
	 * test to unrelated a11y debt; `"todo"` keeps the findings visible until that is fixed properly.
	 */
	parameters: { a11y: { test: "todo" } },
	args: {
		blocks: ["accordion", "callout", "embed", "gallery", "mediaText", "quote"],
		content: draggableBlocksContent,
	},
	async play({ canvas }) {
		/** The nearest ancestor the browser would start a drag from, walking up from inside the block. */
		function dragRootOf(element: Element | null): Element | null {
			return element?.closest('[draggable="true"]') ?? null;
		}

		const byLabel = [
			"Image block",
			"Embed block",
			"Gallery block",
			"Callout block",
			"Quote block",
			"Accordion block",
			"Media with text block",
		];

		for (const label of byLabel) {
			await expect(
				dragRootOf(canvas.getByLabelText(label)),
				`${label} is not draggable`,
			).not.toBeNull();
		}

		// An accordion panel has no label of its own — it is named by the title field inside it — so it
		// is reached through its body instead.
		const panelBody = canvas
			.getByLabelText("Accordion block")
			.querySelector("[data-accordion-item-content]");
		await expect(dragRootOf(panelBody), "accordion panel is not draggable").not.toBeNull();

		// The panel's drag root must be the panel, not the accordion around it: dragging a panel
		// reorders it within its accordion, and if the two collapsed onto one element a panel drag
		// would pick up the whole block.
		await expect(dragRootOf(panelBody)).not.toBe(
			dragRootOf(canvas.getByLabelText("Accordion block")),
		);
	},
	render(props) {
		return (
			<div className="inline-160">
				<RichTextEditor {...props} />
			</div>
		);
	},
};
