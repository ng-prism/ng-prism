import ts from 'typescript';
import type { ApiDocTags } from '../../../plugin/service.types.js';

/**
 * The block that documents a node: the last `/** *\/` above it, as long as it
 * sits right on top of the node and says something. Line comments in between,
 * such as `// eslint-disable-next-line`, keep it attached. TypeScript also
 * attaches a block that floats a few lines above, such as a section banner,
 * and one that is only a ruler (`/** ===== *\/`); neither describes the node.
 */
function readDocBlock(node: ts.Node): ts.JSDoc | undefined {
    const blocks = (node as ts.Node & { jsDoc?: ts.JSDoc[] }).jsDoc;
    const block = blocks?.[blocks.length - 1];

    if (!block) return undefined;

    const sourceFile = node.getSourceFile();
    // The first line is the rest of the block's last line, the last one the indentation of the node.
    const linesBetween = sourceFile.text.slice(block.end, node.getStart(sourceFile)).split('\n').slice(1, -1);

    if (linesBetween.some((line) => !/^\s*\/\//.test(line))) return undefined;

    const stripped = block.getText(sourceFile).replace(/[/*\s]/g, '');

    if (stripped.length === 0 || /^[*=\-_#~]+$/.test(stripped)) return undefined;

    return block;
}

function commentText(comment: string | ts.NodeArray<ts.JSDocComment> | undefined): string | undefined {
    return ts.getTextOfJSDocComment(comment)?.trim() || undefined;
}

/** The comment text of a node without its tags, as written: line breaks and markdown stay. */
export function readDescription(node: ts.Node): string | undefined {
    return commentText(readDocBlock(node)?.comment);
}

/** Angular's template blocks, whose `@` TypeScript takes for the start of a tag. */
const TEMPLATE_BLOCKS = new Set(['if', 'else', 'for', 'empty', 'switch', 'case', 'default', 'defer', 'placeholder', 'loading', 'error', 'let']);

/**
 * Whether a tag is an Angular template block: it has a block's name and goes on like a block, with `(` or `{`; `@else`
 * with `{` or `if (`, `@let` with a name and `=`. `@case` and `@default` only count `inSwitch`, after an `@switch` or
 * `@case` of the same example, so that a JSDoc `@default 5`, `@default { a: 1 }` or `@default (none)` stays a tag.
 */
function isTemplateBlock(tag: ts.JSDocTag, inSwitch: boolean): boolean {
    const name = tag.tagName.text;
    const rest = tag.getSourceFile().text.slice(tag.tagName.end, tag.end);

    if (!TEMPLATE_BLOCKS.has(name)) return false;
    if ((name === 'case' || name === 'default') && !inSwitch) return false;
    if (name === 'let') return /^\s+[\w$]+\s*=/.test(rest);
    if (name === 'else') return /^\s*(?:\{|if\s*\()/.test(rest);
    return /^\s*[({]/.test(rest);
}

/**
 * Whether a tag starts or continues an `@switch`: it is an `@switch` or `@case` itself, or its text holds one that
 * TypeScript left in the text, because an `@` right after another character starts no tag (`<span>@switch (x) {`).
 */
function opensSwitch(tag: ts.JSDocTag): boolean {
    const name = tag.tagName.text;

    return name === 'switch' || name === 'case' || /@(?:switch|case)\b/.test(tag.getSourceFile().text.slice(tag.tagName.end, tag.end));
}

/** The text from after the name of `from` to the end of `to`, as written: each line without the ` * ` in front of it. */
function sourceText(from: ts.JSDocTag, to: ts.JSDocTag): string | undefined {
    const lines = from.getSourceFile().text.slice(from.tagName.end, to.end).split('\n');

    return (
        lines
            .map((line, index) => (index === 0 ? line : line.replace(/^\s*\*? ?/, '')))
            .join('\n')
            .trim() || undefined
    );
}

/**
 * The tags of a block with their text. TypeScript starts a tag at any `@` after a space or at the start of a line, so
 * the line `@for (item of items; track item) {` of an `@example` ends the example and starts a tag `@for`. Template
 * blocks right after an `@example` go back into it, which then reads as written in the source, `@` and all.
 */
function readTags(block: ts.JSDoc | undefined): { tag: ts.JSDocTag; comment: string | undefined }[] {
    const tags = block?.tags ?? [];
    const result: { tag: ts.JSDocTag; comment: string | undefined }[] = [];

    for (let index = 0; index < tags.length; index++) {
        const tag = tags[index];
        let last = index;

        if (tag.tagName.text === 'example') {
            let inSwitch = opensSwitch(tag);

            while (last + 1 < tags.length && isTemplateBlock(tags[last + 1], inSwitch)) {
                last++;
                inSwitch ||= opensSwitch(tags[last]);
            }
        }
        result.push({ tag, comment: last === index ? commentText(tag.comment) : sourceText(tag, tags[last]) });
        index = last;
    }
    return result;
}

/** The tags of a node. Tags without a place in {@link ApiDocTags} are not read. */
export function readDocTags(node: ts.Node): ApiDocTags {
    const result: ApiDocTags = {};

    for (const { tag, comment } of readTags(readDocBlock(node))) {
        switch (tag.tagName.text) {
            case 'deprecated':
                result.deprecated = comment ?? true;
                break;
            case 'experimental':
                result.experimental = true;
                break;
            case 'since':
                if (comment) result.since = comment;
                break;
            case 'version':
                if (comment) result.version = comment;
                break;
            case 'default':
                if (comment) result.default = comment;
                break;
            case 'see': {
                const reference = readSeeReference(tag);

                if (reference) result.see = [...(result.see ?? []), reference];
                break;
            }
            case 'example':
                if (comment) result.example = [...(result.example ?? []), comment];
                break;
        }
    }

    return result;
}

/** Whether a node has a doc block of its own, tags only or not. */
export function isDocumented(node: ts.Node): boolean {
    return readDocBlock(node) !== undefined;
}

/** Whether a node carries an `@internal` tag. */
export function isInternal(node: ts.Node): boolean {
    return readDocBlock(node)?.tags?.some((tag) => tag.tagName.text === 'internal') ?? false;
}

/** The `@param` descriptions of a function-like node, by parameter name. */
export function readParamDescriptions(node: ts.Node): Map<string, string> {
    const result = new Map<string, string>();

    for (const tag of readDocBlock(node)?.tags ?? []) {
        if (!ts.isJSDocParameterTag(tag) || !ts.isIdentifier(tag.name)) continue;

        // `@param name - text` is the TSDoc spelling; the dash is not part of the text.
        const description = commentText(tag.comment)?.replace(/^-\s+/, '');

        if (description) result.set(tag.name.text, description);
    }

    return result;
}

/**
 * What a `@see` points at: the target of a `{@link}`, a name, or a URL. The
 * parser reads a URL as a name followed by `://…` and leaves a stray `*` of the
 * next line behind, so the tag is read from the source instead of from its parts.
 */
function readSeeReference(tag: ts.JSDocTag): string | undefined {
    const body = tag
        .getSourceFile()
        .text.slice(tag.tagName.end, tag.end)
        .split('\n')
        .map((line) => line.replace(/^\s*\*?\s*/, ''))
        .join(' ')
        .trim();

    return /^\{@link(?:code|plain)?\s+([^\s}|]+)/.exec(body)?.[1] ?? (body.split(/\s+/)[0] || undefined);
}
