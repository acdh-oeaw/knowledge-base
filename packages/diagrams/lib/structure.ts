/**
 * What a diagram shows, as text: its nodes, its connections and how its nodes are grouped. A text
 * version of the drawing for anyone who cannot see it or would rather read it — screen reader users
 * above all, for whom a drawing's alt can only summarise.
 *
 * Read from the layout Graphviz made for the drawing, so it can never disagree with it, and every
 * label is the text as drawn: escapes like `\N` expanded, line breaks and HTML-like markup gone.
 * Labels are what a reader sees, never the ids in the source, except for a node drawn without any
 * text, which has nothing else to go by.
 */
export interface DiagramStructure {
	/** The graph's own label, drawn above or below it, if any. */
	title: string | null;
	/** Whether connections have a direction (`digraph`) or not (`graph`). */
	isDirected: boolean;
	/** Every node, in the order the source first mentions it. */
	nodes: Array<string>;
	/** Every connection, in source order. `label` is the text drawn on it, if any. */
	edges: Array<{ from: string; to: string; label: string | null }>;
	/**
	 * Graphviz's clusters (subgraphs named `cluster…`, drawn as a box around their nodes), in source
	 * order, each with the nodes it contains, including those of clusters nested inside it.
	 */
	groups: Array<{ label: string | null; nodes: Array<string> }>;
}

/** A text drawing operation of Graphviz's `json` output (xdot `T`). */
interface TextOperation {
	op: "T";
	pt: [number, number];
	align: "l" | "c" | "r";
	width: number;
	text: string;
}

interface DrawingOperations {
	_ldraw_?: Array<{ op: string } | TextOperation>;
}

interface GraphJson extends DrawingOperations {
	directed: boolean;
	_subgraph_cnt?: number;
	objects?: Array<DrawingOperations & { _gvid: number; name: string; nodes?: Array<number> }>;
	edges?: Array<DrawingOperations & { tail: number; head: number }>;
}

function isTextOperation(operation: { op: string }): operation is TextOperation {
	return operation.op === "T";
}

/**
 * The text a label draws, in reading order. Graphviz draws a label as one run of text per line, and
 * an HTML-like label as one run per change of style, so runs on the same line are joined — with no
 * space where one ends right where the next begins, as in `<b>Data</b>base`.
 */
function drawnText(element: DrawingOperations): string | null {
	const runs = (element._ldraw_ ?? []).filter(isTextOperation).map((operation) => {
		const start =
			operation.align === "l"
				? operation.pt[0]
				: operation.align === "r"
					? operation.pt[0] - operation.width
					: operation.pt[0] - operation.width / 2;

		return {
			text: operation.text,
			line: Math.round(operation.pt[1]),
			start,
			end: start + operation.width,
		};
	});

	/** Graphviz's y axis points up: the first line has the largest y. */
	runs.sort((a, b) => b.line - a.line || a.start - b.start);

	let text = "";
	let previous: (typeof runs)[number] | null = null;

	for (const run of runs) {
		const isContinuation =
			previous != null && previous.line === run.line && run.start - previous.end < 1;
		text += previous == null || isContinuation ? run.text : ` ${run.text}`;
		previous = run;
	}

	const normalized = text.replaceAll(/\s+/g, " ").trim();

	return normalized !== "" ? normalized : null;
}

/** Reads the structure out of the `json` output of the layout the drawing was made from. */
export function readDiagramStructure(json: string): DiagramStructure {
	const graph = JSON.parse(json) as GraphJson;
	const objects = graph.objects ?? [];
	/** Subgraphs come first, then nodes; edges point at nodes by their index in the whole list. */
	const subgraphCount = graph._subgraph_cnt ?? 0;

	const labels = objects.map((object) => drawnText(object) ?? object.name);

	return {
		title: drawnText(graph),
		isDirected: graph.directed,
		nodes: labels.slice(subgraphCount),
		/** In source order as listed; their `_gvid`s number them node by node instead. */
		edges: (graph.edges ?? []).map((edge) => {
			return {
				from: labels[edge.tail] ?? "",
				to: labels[edge.head] ?? "",
				label: drawnText(edge),
			};
		}),
		groups: objects
			.slice(0, subgraphCount)
			.filter((subgraph) => subgraph.name.startsWith("cluster"))
			.map((cluster) => {
				return {
					label: drawnText(cluster),
					nodes: (cluster.nodes ?? []).map((index) => labels[index] ?? ""),
				};
			}),
	};
}
