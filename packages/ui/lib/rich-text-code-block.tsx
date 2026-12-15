import {
	type CodeBlockLanguage,
	codeBlockLanguageIds,
} from "@dariah-eric/database/code-block-languages";
import { CodeBlock } from "@tiptap/extension-code-block";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import {
	NodeViewContent,
	type NodeViewProps,
	NodeViewWrapper,
	ReactNodeViewRenderer,
} from "@tiptap/react";
import { CheckIcon, ChevronDownIcon, CopyIcon } from "lucide-react";
import { type Parser, createHighlightPlugin } from "prosemirror-highlight";
import { createParser } from "prosemirror-highlight/shiki";
import { type ReactNode, useEffect, useState } from "react";
import type { HighlighterCore, LanguageInput } from "shiki/core";

import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from "@/lib/menu";

/**
 * How the editor presents each stored language: the picker's label, and the other names it
 * recognises for it. A `Record`, so adding a language to the stored list fails the build until it
 * is given a label here.
 */
const codeBlockLanguageNames: Record<
	CodeBlockLanguage,
	{ label: string; aliases: ReadonlyArray<string> }
> = {
	bash: { label: "Shell", aliases: ["sh", "shell", "zsh", "console"] },
	css: { label: "CSS", aliases: [] },
	html: { label: "HTML", aliases: ["htm"] },
	javascript: { label: "JavaScript", aliases: ["js", "jsx", "mjs", "cjs"] },
	json: { label: "JSON", aliases: ["jsonc", "json5"] },
	latex: { label: "LaTeX", aliases: ["tex"] },
	markdown: { label: "Markdown", aliases: ["md"] },
	python: { label: "Python", aliases: ["py"] },
	r: { label: "R", aliases: [] },
	sparql: { label: "SPARQL", aliases: ["rq"] },
	sql: { label: "SQL", aliases: ["postgresql", "postgres", "mysql", "sqlite"] },
	turtle: { label: "Turtle", aliases: ["ttl"] },
	typescript: { label: "TypeScript", aliases: ["ts", "tsx", "mts", "cts", "typescriptreact"] },
	xml: { label: "XML / TEI", aliases: ["tei", "xsl", "xslt", "svg"] },
	xquery: { label: "XQuery", aliases: ["xq", "xql"] },
	yaml: { label: "YAML", aliases: ["yml"] },
};

/** The picker's options, in the stored list's order. */
export const codeBlockLanguages = codeBlockLanguageIds.map((id) => {
	return { id, label: codeBlockLanguageNames[id].label };
});

const languageByName = new Map<string, CodeBlockLanguage>(
	codeBlockLanguageIds.flatMap((id) => [
		[id, id],
		...codeBlockLanguageNames[id].aliases.map((alias) => [alias, id] as const),
	]),
);

/**
 * Maps whatever names a code block's language — a fence info string (` ```py `), a pasted
 * `class="language-js"`, VS Code's mode name — to one of the stored language ids, or `null` (plain
 * text) for anything else, so the editor never stores a value a renderer does not know.
 */
export function normalizeCodeBlockLanguage(value: unknown): CodeBlockLanguage | null {
	if (typeof value !== "string") {
		return null;
	}

	return languageByName.get(value.trim().toLowerCase()) ?? null;
}

function getCodeBlockLanguageLabel(language: CodeBlockLanguage | null): string {
	return language != null ? codeBlockLanguageNames[language].label : "Plain text";
}

/**
 * The Shiki grammar for each language, loaded the first time a block uses it so the editor only
 * fetches what a document needs. A language missing here (XQuery has no Shiki grammar) is shown as
 * plain text.
 */
const shikiGrammars: Partial<
	Record<CodeBlockLanguage, { name: string; load: () => LanguageInput }>
> = {
	bash: { name: "shellscript", load: () => import("shiki/langs/shellscript.mjs") },
	css: { name: "css", load: () => import("shiki/langs/css.mjs") },
	html: { name: "html", load: () => import("shiki/langs/html.mjs") },
	javascript: { name: "javascript", load: () => import("shiki/langs/javascript.mjs") },
	json: { name: "json", load: () => import("shiki/langs/json.mjs") },
	latex: { name: "latex", load: () => import("shiki/langs/latex.mjs") },
	markdown: { name: "markdown", load: () => import("shiki/langs/markdown.mjs") },
	python: { name: "python", load: () => import("shiki/langs/python.mjs") },
	r: { name: "r", load: () => import("shiki/langs/r.mjs") },
	sparql: { name: "sparql", load: () => import("shiki/langs/sparql.mjs") },
	sql: { name: "sql", load: () => import("shiki/langs/sql.mjs") },
	turtle: { name: "turtle", load: () => import("shiki/langs/turtle.mjs") },
	typescript: { name: "typescript", load: () => import("shiki/langs/typescript.mjs") },
	xml: { name: "xml", load: () => import("shiki/langs/xml.mjs") },
	yaml: { name: "yaml", load: () => import("shiki/langs/yaml.mjs") },
};

const grammarByShikiName = new Map(
	Object.values(shikiGrammars).map((grammar) => [grammar.name, grammar]),
);

/** Shiki's built-in grammar-less language: tokens in the theme's foreground colour. */
const plainText = "text";

/**
 * The website uses the same pair, so a block looks in the editor as it will on the page. Light is
 * the default; the `.shiki` rules in the stylesheet switch to dark with the colour scheme.
 */
const shikiThemes = { light: "github-light", dark: "github-dark" } as const;

let highlighter: HighlighterCore | null = null;
let highlighterLoading: Promise<void> | null = null;
let parseWithShiki: Parser | null = null;
const grammarsLoading = new Map<string, Promise<void>>();
const grammarsFailed = new Set<string>();

async function loadHighlighter(): Promise<void> {
	const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
		import("shiki/core"),
		import("shiki/engine/javascript"),
	]);

	highlighter = await createHighlighterCore({
		// The JavaScript engine rather than Oniguruma: no WebAssembly to fetch, and `forgiving` skips
		// the odd pattern it cannot translate instead of failing the whole grammar.
		engine: createJavaScriptRegexEngine({ forgiving: true }),
		langs: [],
		themes: [import("shiki/themes/github-light.mjs"), import("shiki/themes/github-dark.mjs")],
	});
	parseWithShiki = createParser(highlighter, { defaultColor: "light", themes: shikiThemes });
}

/**
 * Highlights with Shiki, loading it — and then each grammar — on first use.
 *
 * Returning a promise tells the plugin to leave the block unhighlighted for now and try again once
 * it settles, which is why a failed load is remembered: the block falls back to plain text rather
 * than retrying forever.
 */
const lazyShikiParser: Parser = (options) => {
	if (highlighter == null || parseWithShiki == null) {
		highlighterLoading ??= loadHighlighter();
		return highlighterLoading;
	}

	let language = options.language ?? plainText;
	const grammar = grammarByShikiName.get(language);

	if (grammarsFailed.has(language) || grammar == null) {
		language = plainText;
	} else if (!highlighter.getLoadedLanguages().includes(language)) {
		let loading = grammarsLoading.get(language);
		if (loading == null) {
			loading = highlighter.loadLanguage(grammar.load()).catch(() => {
				grammarsFailed.add(language);
			});
			grammarsLoading.set(language, loading);
		}
		return loading;
	}

	return parseWithShiki({ ...options, language });
};

/**
 * Highlights code outside the editor, where there is no decoration plugin: Shiki and the grammar
 * load as they do for the editor, and the result is the theme pair's HTML, a `.shiki` `pre` with
 * both themes' colours inline. Resolves to `null` when Shiki cannot be loaded.
 */
async function highlightToHtml(
	code: string,
	language: CodeBlockLanguage | null,
): Promise<string | null> {
	try {
		highlighterLoading ??= loadHighlighter();
		await highlighterLoading;
	} catch {
		return null;
	}
	if (highlighter == null) {
		return null;
	}

	const grammar = language != null ? shikiGrammars[language] : undefined;
	let lang = plainText;
	if (grammar != null && !grammarsFailed.has(grammar.name)) {
		if (!highlighter.getLoadedLanguages().includes(grammar.name)) {
			let loading = grammarsLoading.get(grammar.name);
			if (loading == null) {
				loading = highlighter.loadLanguage(grammar.load()).catch(() => {
					grammarsFailed.add(grammar.name);
				});
				grammarsLoading.set(grammar.name, loading);
			}
			await loading;
		}
		if (!grammarsFailed.has(grammar.name)) {
			lang = grammar.name;
		}
	}

	return highlighter.codeToHtml(code, { defaultColor: "light", lang, themes: shikiThemes });
}

/**
 * A stored code block, highlighted as the editor and the website highlight it — for read-only
 * renderers such as the dashboard preview, which draw a document without the editor.
 *
 * The plain code shows until Shiki has loaded, in the same box, so nothing jumps. Shiki's markup is
 * safe to insert: it escapes the code and adds only `span`s with colour styles.
 */
export function HighlightedCodeBlock({
	code,
	language: languageName,
}: Readonly<{ code: string; language: unknown }>): ReactNode {
	const language = normalizeCodeBlockLanguage(languageName);
	const [html, setHtml] = useState<string | null>(null);

	useEffect(() => {
		let isCurrent = true;
		async function highlight() {
			const result = await highlightToHtml(code, language);
			if (isCurrent) {
				setHtml(result);
			}
		}
		void highlight();
		return () => {
			isCurrent = false;
		};
	}, [code, language]);

	const className =
		"my-6 overflow-hidden rounded-md border border-border [&_pre]:my-0! [&_pre]:rounded-none!";

	return html != null ? (
		<div
			className={className}
			data-language={language ?? undefined}
			dangerouslySetInnerHTML={{ __html: html }}
		/>
	) : (
		<div className={className} data-language={language ?? undefined}>
			<pre className="bg-white! text-[#24292e]! dark:bg-[#24292e]! dark:text-[#e1e4e8]!">
				<code>{code}</code>
			</pre>
		</div>
	);
}

const codeBlockLanguageNormalizerKey = new PluginKey("codeBlockLanguageNormalizer");

/**
 * Rewrites every code block's language to a {@link normalizeCodeBlockLanguage}d one after each
 * change, whichever way the block arrived: the ` ``` ` input rule, pasted HTML, or the extension's
 * own VS Code paste handler, which all pass the raw name through.
 *
 * A document opened from storage is not touched until it is edited, so a block stored with some
 * other language keeps it until then; the node view shows it as plain text, which is how the
 * website treats an unknown language too.
 */
export const CodeBlockLanguageNormalizer = new Plugin({
	key: codeBlockLanguageNormalizerKey,
	appendTransaction(transactions, _oldState, newState) {
		if (!transactions.some((transaction) => transaction.docChanged)) {
			return null;
		}

		const { tr } = newState;

		newState.doc.descendants((node: ProseMirrorNode, pos: number) => {
			if (node.type.name === "codeBlock") {
				const language = normalizeCodeBlockLanguage(node.attrs.language);
				if (language !== node.attrs.language) {
					tr.setNodeMarkup(pos, undefined, { ...node.attrs, language });
				}
				return false;
			}

			// Code blocks are blocks: nothing inside a textblock can hold one.
			return !node.isTextblock;
		});

		return tr.docChanged ? tr : null;
	},
});

function CodeBlockNodeView({ editor, node, updateAttributes }: Readonly<NodeViewProps>): ReactNode {
	const language = normalizeCodeBlockLanguage(node.attrs.language);
	const label = getCodeBlockLanguageLabel(language);
	const [hasCopied, setHasCopied] = useState(false);

	async function copy() {
		try {
			await navigator.clipboard.writeText(node.textContent);
			setHasCopied(true);
		} catch {
			// Denied, or unavailable on an insecure origin: nothing was copied, so no tick.
		}
	}

	useEffect(() => {
		if (!hasCopied) {
			return;
		}

		const timeout = setTimeout(() => {
			setHasCopied(false);
		}, 2000);

		return () => {
			clearTimeout(timeout);
		};
	}, [hasCopied]);

	return (
		<NodeViewWrapper aria-label={`Code block: ${label}`} className="group relative" role="group">
			{/*
			    Chrome, not content: `contentEditable={false}` keeps ProseMirror from treating the
			    controls as part of the code. They sit over the block's top edge, which the `pre` makes room
			    for, so they never cover the first line.
			*/}
			<div
				className="absolute inset-e-2 inset-bs-2 z-10 flex items-center gap-x-1 text-xs text-muted-fg"
				contentEditable={false}
			>
				{editor.isEditable ? (
					<Menu>
						<MenuTrigger
							aria-label={`Code language: ${label}`}
							className="inline-flex cursor-pointer items-center gap-x-1 rounded-sm px-1.5 py-0.5 hover:bg-fg/10 hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{label}
							<ChevronDownIcon className="block-3 inline-3" />
						</MenuTrigger>
						<MenuContent
							disallowEmptySelection={true}
							placement="bottom end"
							selectedKeys={[language ?? "plaintext"]}
							selectionMode="single"
						>
							<MenuItem
								id="plaintext"
								onAction={() => {
									updateAttributes({ language: null });
								}}
							>
								<MenuLabel>{"Plain text"}</MenuLabel>
							</MenuItem>
							{codeBlockLanguages.map((entry) => (
								<MenuItem
									key={entry.id}
									id={entry.id}
									onAction={() => {
										updateAttributes({ language: entry.id });
									}}
								>
									<MenuLabel>{entry.label}</MenuLabel>
								</MenuItem>
							))}
						</MenuContent>
					</Menu>
				) : (
					<span className="px-1.5 py-0.5">{label}</span>
				)}
				<button
					aria-label={hasCopied ? "Copied" : "Copy code"}
					className="rounded-sm p-1 hover:bg-fg/10 hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => {
						void copy();
					}}
					type="button"
				>
					{hasCopied ? (
						<CheckIcon className="block-3.5 inline-3.5" />
					) : (
						<CopyIcon className="block-3.5 inline-3.5" />
					)}
				</button>
			</div>
			{/* The block's colours come from the theme, on the node-view container, so the `richtext` dark
			    `pre` background is dropped here. */}
			<pre className="my-0! bg-transparent! pbs-10! text-inherit!" spellCheck={false}>
				<NodeViewContent<"code">
					as="code"
					className={language != null ? `language-${language}` : undefined}
				/>
			</pre>
		</NodeViewWrapper>
	);
}

/**
 * A block of preformatted code, marked with the language it is written in.
 *
 * Keeps the starter kit's node name and shape — `{ type: "codeBlock", attrs: { language } }`
 * holding plain text — so the code blocks documents already hold (the ` ``` ` input rule has always
 * made them) stay valid. Highlighting is a decoration in the editor and is never stored: the
 * website highlights from the language and the text, with the same Shiki themes.
 *
 * Tab still moves focus rather than indenting: a code block that swallowed Tab would trap a
 * keyboard user inside the editor.
 */
export const CodeBlockNode = CodeBlock.extend({
	addNodeView() {
		return ReactNodeViewRenderer(CodeBlockNodeView, {
			// The container, not the wrapper inside it, is what the highlighter's node decoration styles
			// with the theme's background. Its fallback colours are the same theme's, so a block looks
			// right before Shiki has loaded too; `shiki` opts it into the dark-scheme rules.
			className:
				"shiki my-6 overflow-hidden rounded-md border border-border bg-white text-[#24292e] [--shiki-dark-bg:#24292e] [--shiki-dark:#e1e4e8]",
		});
	},
	addProseMirrorPlugins() {
		return [
			...(this.parent?.() ?? []),
			createHighlightPlugin({
				languageExtractor(node) {
					const language = normalizeCodeBlockLanguage(node.attrs.language);
					return (language != null ? shikiGrammars[language]?.name : undefined) ?? plainText;
				},
				nodeTypes: [this.name],
				parser: lazyShikiParser,
			}),
			CodeBlockLanguageNormalizer,
		];
	},
}).configure({
	defaultLanguage: null,
});
