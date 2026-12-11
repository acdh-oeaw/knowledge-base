"use client";

import { type DiagramSyntax, normalizeDiagramSyntax } from "@dariah-eric/database/diagram-syntaxes";
import type { DiagramRenderResult, DiagramStructure } from "@dariah-eric/diagrams";
import { type JSONContent, Node } from "@tiptap/core";
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";

import { Button } from "@/lib/button";
import { InlineRichTextEditor } from "@/lib/inline-rich-text-editor";
import { InlineRichTextRenderer } from "@/lib/inline-rich-text-renderer";
import { Input } from "@/lib/input";
import { isEmptyRichTextDocument } from "@/lib/rich-text";
import { parseCaptionAttr, serializeCaptionAttr } from "@/lib/rich-text-block-attrs";
import { inlineFootnoteExtensions } from "@/lib/rich-text-footnote-node";
import { blockPanelFooterClassName, useContainerDraggable } from "@/lib/rich-text-node-chrome";
import { TextArea } from "@/lib/textarea";

export const diagramNodeType = "diagram";

const diagramSyntaxLabel: Record<DiagramSyntax, string> = {
	graphviz: "Graphviz",
};

/** What a new diagram starts with: enough to show the preview working and the shape of DOT. */
export const diagramStarterSource = "digraph {\n  rankdir=LR\n  A -> B -> C\n}";

/** How long the preview waits after the last keystroke before redrawing. */
const previewDelay = 300;

/**
 * What a diagram shows, as text: the text version readers get next to the drawing (see
 * `DiagramStructure`), so an author sees what it will say. Connections read as "a to b" (or "a and
 * b" without direction); the arrow between them is only drawn.
 */
function DiagramTextVersion({ structure }: Readonly<{ structure: DiagramStructure }>): ReactNode {
	const connected = new Set(structure.edges.flatMap((edge) => [edge.from, edge.to]));
	const unconnected = structure.nodes.filter((node) => !connected.has(node));

	return (
		<details className="text-sm">
			<summary className="cursor-default text-muted-fg">{"Text version"}</summary>
			<div className="flex flex-col gap-y-2 pbs-2">
				{structure.title != null ? <p>{structure.title}</p> : null}
				{structure.edges.length > 0 ? (
					<ul className="list-disc ps-5">
						{structure.edges.map((edge, index) => (
							// oxlint-disable-next-line react/no-array-index-key -- Edges carry no id, and may repeat.
							<li key={index}>
								{edge.from} <span aria-hidden={true}>{structure.isDirected ? "→" : "–"}</span>
								<span className="sr-only">{structure.isDirected ? "to" : "and"}</span> {edge.to}
								{edge.label != null ? `: ${edge.label}` : null}
							</li>
						))}
					</ul>
				) : null}
				{unconnected.length > 0 ? <p>{`Not connected: ${unconnected.join(", ")}`}</p> : null}
				{structure.groups.length > 0 ? (
					<ul className="list-disc ps-5">
						{structure.groups.map((group, index) => (
							// oxlint-disable-next-line react/no-array-index-key -- Groups carry no id, and may repeat.
							<li key={index}>{`${group.label ?? "Group"}: ${group.nodes.join(", ")}`}</li>
						))}
					</ul>
				) : null}
			</div>
		</details>
	);
}

/**
 * A diagram drawn from its source, or the reason it could not be, with its text version below.
 *
 * The drawing is one image, named by `alt` — or, where there is none yet, by the element
 * `labelledBy` points at, such as the caption. With neither it is not presented as an image, which
 * would have no name, and the labels drawn in it are read instead.
 *
 * Exported for read-only renderers such as the dashboard preview, which draw a stored diagram
 * without the editor.
 *
 * Graphviz loads on the first render, so the space is held — at the height of the last drawing —
 * while it does, rather than collapsing and jumping.
 */
export function DiagramPreview({
	alt,
	delay = 0,
	labelledBy,
	onResult,
	source,
	syntax,
}: Readonly<{
	alt: string | null;
	delay?: number;
	labelledBy?: string;
	onResult?: (result: DiagramRenderResult) => void;
	source: string;
	syntax: DiagramSyntax;
}>): ReactNode {
	const containerRef = useRef<HTMLDivElement>(null);
	const [error, setError] = useState<string | null>(null);
	const [structure, setStructure] = useState<DiagramStructure | null>(null);
	const reportResult = useEffectEvent((result: DiagramRenderResult) => {
		onResult?.(result);
	});

	useEffect(() => {
		let isCurrent = true;

		async function draw() {
			// Imported here rather than at the top, so the renderer — its SVG parser, and Graphviz behind
			// it — only loads in an editor that actually shows a diagram.
			const { renderDiagram } = await import("@dariah-eric/diagrams");
			const result = await renderDiagram(syntax, source);
			if (!isCurrent) {
				return;
			}
			if (result.status === "success") {
				// Markup from `renderDiagram`, which keeps only what Graphviz draws with: no scripts, links
				// or anything that loads.
				if (containerRef.current != null) {
					containerRef.current.innerHTML = result.svg;
				}
				setStructure(result.structure);
				setError(null);
			} else {
				setError(result.message);
			}
			reportResult(result);
		}

		const timeout = setTimeout(() => {
			void draw();
		}, delay);

		return () => {
			isCurrent = false;
			clearTimeout(timeout);
		};
	}, [delay, source, syntax]);

	return (
		<div className="flex flex-col gap-y-2">
			<div
				ref={containerRef}
				{...(alt != null && alt !== ""
					? { "aria-label": alt, role: "img" }
					: labelledBy != null
						? { "aria-labelledby": labelledBy, role: "img" }
						: null)}
				className={twMerge(
					"flex justify-center overflow-x-auto min-block-16 [&_svg]:block-auto [&_svg]:max-inline-full",
					error != null && "opacity-40",
				)}
			/>
			{structure != null && error == null ? <DiagramTextVersion structure={structure} /> : null}
			{error != null ? (
				<p className="font-mono text-xs whitespace-pre-wrap text-danger" role="alert">
					{error}
				</p>
			) : null}
		</div>
	);
}

interface DiagramNodeViewProps extends NodeViewProps {
	hasFootnotes?: boolean;
}

function DiagramNodeView({
	deleteNode,
	editor,
	getPos,
	hasFootnotes = false,
	node,
	selected,
	updateAttributes,
}: Readonly<DiagramNodeViewProps>): ReactNode {
	const syntax = normalizeDiagramSyntax(node.attrs.syntax);
	const source = (node.attrs.source as string | null) ?? "";
	const alt = node.attrs.alt as string | null;
	const caption = node.attrs.caption as JSONContent | null;

	const isNew = alt == null;
	const [isEditing, setIsEditing] = useState(isNew && editor.isEditable);
	const [sourceInput, setSourceInput] = useState(source);
	const [altInput, setAltInput] = useState(alt ?? "");
	const [captionJson, setCaptionJson] = useState<JSONContent | null>(caption);
	const [isDrawable, setIsDrawable] = useState(false);

	// Never draggable while the panel is open, so selecting text in the source starts no drag.
	const wrapperRef = useContainerDraggable(editor.isEditable && !isEditing);

	const sourceInputId = useId();
	const altInputId = useId();
	const altHintId = useId();
	const captionId = useId();

	const canApply = isDrawable && sourceInput.trim() !== "" && altInput.trim() !== "";

	function startEditing() {
		const pos = getPos();
		if (typeof pos === "number") {
			editor.commands.setNodeSelection(pos);
		}
		setSourceInput(source);
		setAltInput(alt ?? "");
		setCaptionJson(caption);
		setIsEditing(true);
	}

	function apply() {
		if (!canApply) {
			return;
		}
		updateAttributes({
			alt: altInput.trim(),
			caption: isEmptyRichTextDocument(captionJson) ? null : captionJson,
			source: sourceInput,
			syntax,
		});
		setIsEditing(false);
	}

	return (
		<NodeViewWrapper
			ref={wrapperRef}
			aria-label="Diagram block"
			className={twMerge(
				"my-2 overflow-clip rounded-lg border border-input bg-bg transition-shadow",
				selected && "border-primary ring-2 ring-primary/20",
			)}
			contentEditable={false}
			data-drag-handle={isEditing || !editor.isEditable ? undefined : ""}
			onDoubleClick={() => {
				if (editor.isEditable && !isEditing) {
					startEditing();
				}
			}}
			role="group"
		>
			{isEditing ? (
				<div className="flex flex-col gap-y-3 p-4 select-none **:[[contenteditable]]:select-text [&_input]:select-text [&_textarea]:select-text">
					<div className="flex flex-col gap-y-1">
						<label className="text-sm/6 font-medium" htmlFor={sourceInputId}>
							{`${diagramSyntaxLabel[syntax]} source`}
						</label>
						<TextArea
							className="font-mono text-sm"
							id={sourceInputId}
							onChange={(event) => {
								setSourceInput(event.target.value);
							}}
							rows={8}
							spellCheck={false}
							value={sourceInput}
						/>
					</div>
					<div className="rounded-md border border-border p-3">
						<DiagramPreview
							alt={altInput.trim() || null}
							delay={previewDelay}
							onResult={(result) => {
								setIsDrawable(result.status === "success");
							}}
							source={sourceInput}
							syntax={syntax}
						/>
					</div>
					<div className="flex flex-col gap-y-1">
						<label className="text-sm/6 font-medium" htmlFor={altInputId}>
							{"Alternative text"}
						</label>
						<Input
							aria-describedby={altHintId}
							id={altInputId}
							onChange={(event) => {
								setAltInput(event.target.value);
							}}
							placeholder="For example: How a record travels from its source to the repository"
							value={altInput}
						/>
						<p className="text-xs text-muted-fg" id={altHintId}>
							{
								"What the diagram shows, in one sentence, for readers who cannot see it. They also get the text version above, which lists its connections; explain anything more in the caption or the text around the diagram."
							}
						</p>
					</div>
					<div className="flex flex-col gap-y-1">
						<span className="text-sm/6 font-medium">{"Caption"}</span>
						<InlineRichTextEditor
							aria-label="Caption"
							content={caption ?? undefined}
							extensions={hasFootnotes ? inlineFootnoteExtensions : undefined}
							onChange={setCaptionJson}
						/>
					</div>
					<div className={blockPanelFooterClassName}>
						<Button intent="primary" isDisabled={!canApply} onPress={apply} size="sm" type="button">
							{"Apply"}
						</Button>
						{isNew ? (
							<Button intent="outline" onPress={deleteNode} size="sm" type="button">
								{"Remove"}
							</Button>
						) : (
							<Button
								intent="outline"
								onPress={() => {
									setIsEditing(false);
								}}
								size="sm"
								type="button"
							>
								{"Cancel"}
							</Button>
						)}
					</div>
				</div>
			) : (
				<figure className="m-0!">
					<div className="p-4">
						<DiagramPreview
							alt={alt != null && alt.trim() !== "" ? alt.trim() : null}
							labelledBy={!isEmptyRichTextDocument(caption) ? captionId : undefined}
							source={source}
							syntax={syntax}
						/>
					</div>
					{!isEmptyRichTextDocument(caption) ? (
						<figcaption id={captionId}>
							<InlineRichTextRenderer
								className="border-bs border-border px-4 py-2 text-muted-fg"
								content={caption!}
							/>
						</figcaption>
					) : null}
					{editor.isEditable ? (
						<div className="flex items-center justify-between gap-x-2 border-bs border-border px-4 py-2">
							<span className="truncate text-xs text-muted-fg min-inline-0">
								{`${diagramSyntaxLabel[syntax]} · ${alt ?? ""}`}
							</span>
							<div className="flex shrink-0 gap-x-1">
								<button
									aria-label="Edit diagram"
									className="rounded-sm p-1 text-muted-fg hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
									onClick={startEditing}
									type="button"
								>
									<PencilIcon className="block-3.5 inline-3.5" />
								</button>
								<button
									aria-label="Remove diagram"
									className="rounded-sm p-1 text-muted-fg hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
									onClick={deleteNode}
									type="button"
								>
									<Trash2Icon className="block-3.5 inline-3.5" />
								</button>
							</div>
						</div>
					) : null}
				</figure>
			)}
		</NodeViewWrapper>
	);
}

/**
 * A diagram drawn from text: `{ syntax, source, alt, caption }`.
 *
 * Only the source is stored, never a drawing, so a diagram stays editable as text and every
 * renderer draws (and styles) it its own way — the editor in the browser, the website on its
 * server. `alt` is required before a diagram is applied: a picture of a graph says nothing to a
 * screen reader. It is a short summary; the full picture is the text version derived from the
 * source (`DiagramStructure`), with the caption and the text around the diagram.
 *
 * A `block`, not `media`: it stays inside its richtext block on save rather than becoming a content
 * block of its own, the same as a quote.
 */
export function createDiagramNode(hasFootnotes = false): Node {
	return Node.create({
		name: diagramNodeType,
		group: "block",
		atom: true,
		draggable: true,
		selectable: true,

		addAttributes() {
			return {
				syntax: { default: "graphviz" },
				source: { default: "" },
				alt: { default: null },
				caption: { default: null },
			};
		},

		parseHTML() {
			return [
				{
					tag: "figure[data-diagram]",
					getAttrs(dom) {
						return {
							syntax: normalizeDiagramSyntax(dom.dataset.syntax),
							source: dom.dataset.source ?? "",
							alt: dom.dataset.alt ?? null,
							caption: parseCaptionAttr(dom.dataset.caption),
						};
					},
				},
			];
		},

		renderHTML({ node }) {
			return [
				"figure",
				{
					"data-diagram": "",
					"data-syntax": normalizeDiagramSyntax(node.attrs.syntax),
					"data-source": node.attrs.source as string,
					"data-alt": node.attrs.alt as string | null,
					"data-caption": serializeCaptionAttr(node.attrs.caption as JSONContent | null),
				},
			];
		},

		addNodeView() {
			return ReactNodeViewRenderer((props) => (
				<DiagramNodeView {...props} hasFootnotes={hasFootnotes} />
			));
		},
	});
}
