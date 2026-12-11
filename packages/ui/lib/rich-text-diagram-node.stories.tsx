import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor, within } from "storybook/test";

import { DiagramPreview } from "./rich-text-diagram-node";

const meta = {
	title: "Components/RichTextEditor/DiagramPreview",
	component: DiagramPreview,
	args: {
		alt: "How a record travels from its source to the repository",
		source: 'digraph {\n  rankdir=LR\n  Source -> Metadata -> Repository [label="publish"]\n}',
		syntax: "graphviz",
	},
} satisfies Meta<typeof DiagramPreview>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Drawn, named by its alt text, with its text version below. */
export const Default: Story = {
	async play({ canvasElement }) {
		const canvas = within(canvasElement);
		await waitFor(
			async () => {
				await expect(canvasElement.querySelector("svg")).not.toBeNull();
			},
			{ timeout: 10_000 },
		);
		await expect(
			canvas.getByRole("img", { name: "How a record travels from its source to the repository" }),
		).toBeInTheDocument();
		await expect(canvas.getByText("Text version")).toBeInTheDocument();
	},
};

/** Without alt text, named by the element `labelledBy` points at, such as the caption. */
export const LabelledByCaption: Story = {
	args: { alt: null, labelledBy: "diagram-caption" },
	render(props) {
		return (
			<figure>
				<DiagramPreview {...props} />
				<figcaption id="diagram-caption">{"Figure 1: The ingest pipeline"}</figcaption>
			</figure>
		);
	},
	async play({ canvasElement }) {
		await waitFor(
			async () => {
				await expect(canvasElement.querySelector("svg")).not.toBeNull();
			},
			{ timeout: 10_000 },
		);
		await expect(
			within(canvasElement).getByRole("img", { name: "Figure 1: The ingest pipeline" }),
		).toBeInTheDocument();
	},
};

/** A source that does not draw shows Graphviz's message instead. */
export const Invalid: Story = {
	args: { source: "digraph { A -> }" },
	async play({ canvasElement }) {
		await waitFor(
			async () => {
				await expect(within(canvasElement).getByRole("alert")).toBeInTheDocument();
			},
			{ timeout: 10_000 },
		);
	},
};
