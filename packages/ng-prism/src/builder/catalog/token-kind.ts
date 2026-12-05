import type { CatalogTokenKind } from '../../catalog/index.js';

const LENGTH = /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%|vw|vh|vmin|vmax|ch|ex|pt)$/i;
const ZERO = /^0$/;
const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const COLOR_FUNCTION = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(.*\)$/is;
const COLOR_KEYWORD = /^(?:transparent|currentcolor)$/i;
const GENERIC_FAMILY = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|emoji|math|fangsong)$/i;
const QUOTED = /^(?:"[^]*"|'[^]*')$/;

/** A size is up to four lengths, as in `border-radius: 24px 24px 0 0`. */
const MAX_SIZE_LENGTHS = 4;

/**
 * What a design token is, from its name and value: a color (a hex, a color function, `transparent` or `currentColor`),
 * a shadow (a name with `shadow` in it, or a value made of lengths and colors, with `inset`), a size (one to four
 * lengths, or `0`), a font (a name with `font-family` in it, or a list that has a quoted name or a generic family) or,
 * for everything else, `'other'`, such as an easing, a duration or a map. A color or size by its value comes before a
 * shadow by its name, so that `--shadow-color: #000` is a color.
 *
 * It does not know the named colors: `red` is `'other'`.
 */
export function tokenKind(name: string, value: string): CatalogTokenKind {
    const text = value.trim();
    const words = split(text, /\s/);
    const items = split(text, /,/);
    const single = words.length === 1 && items.length === 1;

    if (single && isColor(text)) return 'color';
    if (/shadow/i.test(name) || isShadow(split(text, /[\s,]/))) return 'shadow';
    if (items.length === 1 && words.length >= 1 && words.length <= MAX_SIZE_LENGTHS && words.every(isLength)) return 'size';
    if (/font-family/i.test(name) || isFontList(items, single)) return 'font';
    return 'other';
}

function isLength(word: string): boolean {
    return LENGTH.test(word) || ZERO.test(word);
}

function isColor(word: string): boolean {
    return HEX_COLOR.test(word) || COLOR_FUNCTION.test(word) || COLOR_KEYWORD.test(word);
}

/** Only lengths, colors and `inset`, with at least one length and one color: `0 2px 4px rgba(0, 0, 0, 0.2)`, but not `1px solid #ccc`. */
function isShadow(words: readonly string[]): boolean {
    return words.every((word) => isLength(word) || isColor(word) || word.toLowerCase() === 'inset') && words.some(isLength) && words.some(isColor);
}

/** A list with a quoted name or a generic family in it, or a generic family alone: `'Inter', sans-serif`. */
function isFontList(items: readonly string[], single: boolean): boolean {
    if (items.length > 1) return items.some((item) => QUOTED.test(item) || GENERIC_FAMILY.test(item));
    return single && GENERIC_FAMILY.test(items[0]);
}

/** `text` cut at every `separator` outside of parentheses, brackets and quotes, without the empty pieces. */
function split(text: string, separator: RegExp): string[] {
    const pieces: string[] = [];
    let depth = 0;
    let quote: string | undefined;
    let start = 0;

    for (let index = 0; index < text.length; index++) {
        const char = text[index];

        if (quote !== undefined) {
            if (char === '\\') index++;
            else if (char === quote) quote = undefined;
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === '(' || char === '[') {
            depth++;
        } else if (char === ')' || char === ']') {
            depth = Math.max(0, depth - 1);
        } else if (depth === 0 && separator.test(char)) {
            pieces.push(text.slice(start, index));
            start = index + 1;
        }
    }
    pieces.push(text.slice(start));
    return pieces.map((piece) => piece.trim()).filter((piece) => piece !== '');
}
