/** An `@import` rule of a stylesheet, as {@link cssImports} finds it. */
export interface CssImport {
    /** Where the rule starts in the CSS. */
    start: number;
    /** Where it ends, after its `;`. */
    end: number;
    /** The rule as it is written, for a message. */
    text: string;
    /** The address it names, from `url(…)` or a string; `undefined` when it names none. */
    url: string | undefined;
    /** Its cascade layer: the name of `layer(name)`, `''` for an anonymous `layer`, `undefined` for none. */
    layer?: string;
    /** The condition of `supports(…)`. */
    supports?: string;
    /** Its media query list. */
    media?: string;
}

/** `@import` and no more of a name, in any case. */
const IMPORT_AT = /^@import(?![\w-])/i;

/** The address of an import: `url()` with the address in double quotes, single quotes or none, or a string. */
const ADDRESS = /^(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)|"([^"]*)"|'([^']*)')/i;

/**
 * The `@import` rules at the top level of `css`, in order: not those in a comment, a string or a block, where CSS does
 * not take them. Each with what it imports and the conditions it imports it under.
 */
export function cssImports(css: string): CssImport[] {
    const imports: CssImport[] = [];
    let depth = 0;

    for (let index = 0; index < css.length;) {
        const char = css[index];

        if (char === '/' && css[index + 1] === '*') {
            index = commentEnd(css, index);
        } else if (char === '"' || char === "'") {
            index = stringEnd(css, index);
        } else if (depth === 0 && char === '@' && IMPORT_AT.test(css.slice(index, index + 8))) {
            const end = statementEnd(css, index + '@import'.length);

            imports.push({ start: index, end, text: css.slice(index, end).trim(), ...importPrelude(css.slice(index + '@import'.length, end).replace(/;$/, '')) });
            index = end;
        } else {
            if (char === '{') depth += 1;
            else if (char === '}') depth = Math.max(0, depth - 1);
            index += 1;
        }
    }
    return imports;
}

/**
 * `css` under the conditions of `rule`, as the browser applies the stylesheet that `rule` imports: in `@media` with its
 * media query list, in `@supports` with its condition, and in `@layer` with its layer, in this order from the outside.
 */
export function underConditions(css: string, { layer, supports, media }: Pick<CssImport, 'layer' | 'supports' | 'media'>): string {
    let wrapped = css;

    if (layer !== undefined) wrapped = `@layer${layer === '' ? '' : ` ${layer}`} {\n${wrapped}\n}`;
    // A declaration (`display: grid`) needs the parentheses, and a condition may have them.
    if (supports !== undefined) wrapped = `@supports (${supports}) {\n${wrapped}\n}`;
    if (media !== undefined) wrapped = `@media ${media} {\n${wrapped}\n}`;
    return wrapped;
}

/** What an import names after `@import`: its address, then `layer`, `supports()` and the media queries, each optional. */
function importPrelude(prelude: string): Pick<CssImport, 'url' | 'layer' | 'supports' | 'media'> {
    const text = prelude.replace(/\/\*[\s\S]*?\*\//g, ' ').trim();
    const address = ADDRESS.exec(text);

    if (address === null) return { url: undefined };

    const url = address.slice(1).find((group) => group !== undefined) ?? '';
    let rest = text.slice(address[0].length).trim();
    let layer: string | undefined;
    let supports: string | undefined;

    if (/^layer(?![\w(-])/i.test(rest)) {
        layer = '';
        rest = rest.slice('layer'.length).trim();
    } else if (/^layer\(/i.test(rest)) {
        const close = closingParen(rest, 'layer'.length);

        layer = rest.slice('layer('.length, close).trim();
        rest = rest.slice(close + 1).trim();
    }
    if (/^supports\(/i.test(rest)) {
        const close = closingParen(rest, 'supports'.length);

        supports = rest.slice('supports('.length, close).trim();
        rest = rest.slice(close + 1).trim();
    }
    return { url, ...(layer !== undefined && { layer }), ...(supports !== undefined && { supports }), ...(rest !== '' && { media: rest }) };
}

/** Where the statement from `from` ends: after its `;`, or before the block or the end that comes first. */
function statementEnd(css: string, from: number): number {
    let parens = 0;

    for (let index = from; index < css.length;) {
        const char = css[index];

        if (char === '/' && css[index + 1] === '*') {
            index = commentEnd(css, index);
            continue;
        }
        if (char === '"' || char === "'") {
            index = stringEnd(css, index);
            continue;
        }
        if (char === '(') parens += 1;
        else if (char === ')') parens = Math.max(0, parens - 1);
        else if (parens === 0 && char === ';') return index + 1;
        else if (parens === 0 && (char === '{' || char === '}')) return index;
        index += 1;
    }
    return css.length;
}

/** The index of the `)` that closes the `(` at `open`, or the end of `text`. */
function closingParen(text: string, open: number): number {
    let parens = 0;

    for (let index = open; index < text.length;) {
        const char = text[index];

        if (char === '"' || char === "'") {
            index = stringEnd(text, index);
            continue;
        }
        if (char === '(') parens += 1;
        else if (char === ')' && (parens -= 1) === 0) return index;
        index += 1;
    }
    return text.length;
}

/** The index after the comment that starts at `start`. */
function commentEnd(css: string, start: number): number {
    const end = css.indexOf('*/', start + 2);

    return end === -1 ? css.length : end + 2;
}

/** The index after the string that starts at `start`, with its escapes. */
function stringEnd(css: string, start: number): number {
    const quote = css[start];

    for (let index = start + 1; index < css.length; index += 1) {
        if (css[index] === '\\') index += 1;
        else if (css[index] === quote || css[index] === '\n') return index + 1;
    }
    return css.length;
}
