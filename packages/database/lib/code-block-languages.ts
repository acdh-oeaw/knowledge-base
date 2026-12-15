/**
 * The values a richtext `codeBlock` node's `attrs.language` may hold, besides `null` for plain
 * text.
 *
 * Part of the stored content model, like the placeholder value kinds: the editor only ever stores
 * one of these, and the API documents the list from here, so a renderer knows every value it can
 * receive. Each id names a language, not a grammar — how a language is labelled, recognised or
 * highlighted is up to whoever presents it.
 */
export const codeBlockLanguageIds = [
	"bash",
	"css",
	"html",
	"javascript",
	"json",
	"latex",
	"markdown",
	"python",
	"r",
	"sparql",
	"sql",
	"turtle",
	"typescript",
	"xml",
	"xquery",
	"yaml",
] as const;

export type CodeBlockLanguage = (typeof codeBlockLanguageIds)[number];
