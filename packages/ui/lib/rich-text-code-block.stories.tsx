import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { HighlightedCodeBlock } from "./rich-text-code-block";

const meta = {
	title: "Components/RichTextEditor/HighlightedCodeBlock",
	component: HighlightedCodeBlock,
	decorators: [
		(Story) => (
			<div className="richtext richtext-sm max-inline-2xl">
				<Story />
			</div>
		),
	],
	args: {
		code: 'def greet(name):\n    return f"Hello, {name}"\n',
		language: "python",
	},
} satisfies Meta<typeof HighlightedCodeBlock>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Highlighted once Shiki and the language's grammar have loaded. */
export const Default: Story = {
	async play({ canvasElement }) {
		await waitFor(
			async () => {
				await expect(canvasElement.querySelector("pre.shiki span[style]")).not.toBeNull();
			},
			{ timeout: 5000 },
		);
		await expect(canvasElement.querySelector("pre")).toHaveTextContent('return f"Hello, {name}"');
	},
};

/** A language the editor stores under an alias is normalised first. */
export const Alias: Story = {
	args: { code: "const answer: number = 42;", language: "ts" },
	async play({ canvasElement }) {
		await waitFor(
			async () => {
				await expect(
					canvasElement.querySelector("[data-language='typescript'] pre.shiki"),
				).not.toBeNull();
			},
			{ timeout: 5000 },
		);
	},
};

/** Without a language, or with one Shiki has no grammar for, the code is set in the theme's colours. */
export const PlainText: Story = {
	args: { code: "for $x in //item return $x", language: "xquery" },
	async play({ canvasElement }) {
		await waitFor(
			async () => {
				await expect(canvasElement.querySelector("pre.shiki")).not.toBeNull();
			},
			{ timeout: 5000 },
		);
		await expect(canvasElement.querySelector("pre")).toHaveTextContent(
			"for $x in //item return $x",
		);
	},
};
