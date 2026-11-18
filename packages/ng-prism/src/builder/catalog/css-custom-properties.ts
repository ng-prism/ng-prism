/** A custom property of a stylesheet, as one rule sets it. */
export interface CssCustomProperty {
    /** With its two hyphens: `--brand`. */
    name: string;
    /** As written, with its whitespace collapsed and without `!important`. */
    value: string;
    /** Where it is set, with the conditions of the at-rules around it in front: `@media (prefers-color-scheme: dark) :root`. */
    selector: string;
}

/** The place in the stylesheet that a custom property is read in: the conditions that apply, and the rule it is in. */
interface Scope {
    conditions: readonly string[];
    selector: string | undefined;
}

/** The at-rules whose blocks hold rules of their own, and so custom properties that are set under a condition. */
const CONDITION_RULES = new Set(['media', 'supports', 'layer', 'container', 'scope']);
const DECLARATION = /--[^\s:;{}()"']*\s*:/y;

/**
 * The custom properties a stylesheet sets, in the order it writes them. A name that several rules set is listed once
 * per rule, with the selector of that rule, and the conditions of the `@media`, `@supports`, `@layer`, `@container`
 * and `@scope` around it in front of the selector. A rule inside a rule (CSS nesting) is read with its parents'
 * selector: `&` stands for it, and without one the rule applies below it. Custom properties of `@font-face`,
 * `@keyframes`, `@property` and every other at-rule are not tokens. A property with an empty value says nothing and
 * is left out.
 *
 * This is no CSS parser: it follows strings, comments, parentheses and braces, and nothing else, which is all it takes
 * to find where a rule, a block and a declaration end.
 */
export function readCssCustomProperties(css: string): CssCustomProperty[] {
    const text = stripComments(css);
    const found: CssCustomProperty[] = [];
    let index = 0;

    // A stray `}` ends the level it is read on, and the rest of the stylesheet is read as a new one.
    while (index < text.length) index = readBlock(text, index, { conditions: [], selector: undefined }, found);
    return found;
}

/** Reads statements from `from` to the `}` that ends the block, or to the end of the text, and returns where it stopped. */
function readBlock(text: string, from: number, scope: Scope, found: CssCustomProperty[]): number {
    let index = from;

    while (index < text.length) {
        index = skipWhitespace(text, index);

        if (index >= text.length) break;
        if (text[index] === '}') return index + 1;
        if (text[index] === ';') {
            index++;
            continue;
        }

        DECLARATION.lastIndex = index;

        const declaration = DECLARATION.exec(text);

        if (declaration !== null) {
            const valueStart = index + declaration[0].length;
            const valueEnd = endOfValue(text, valueStart);
            const value = text
                .slice(valueStart, valueEnd)
                .replace(/\s+/g, ' ')
                .replace(/\s*!important$/i, '')
                .trim();

            if (scope.selector !== undefined && value !== '') {
                found.push({ name: declaration[0].replace(/\s*:$/, ''), value, selector: [...scope.conditions, scope.selector].join(' ') });
            }
            index = valueEnd;
            continue;
        }

        const stop = endOfStatement(text, index);
        const prelude = text.slice(index, stop).replace(/\s+/g, ' ').trim();

        if (text[stop] !== '{') {
            // A statement without a block, such as `@import`; a `}` after it ends the block on the next turn.
            index = text[stop] === ';' ? stop + 1 : stop;
        } else if (prelude === '') {
            index = endOfBlock(text, stop + 1);
        } else if (!prelude.startsWith('@')) {
            const selector = scope.selector === undefined ? prelude : nest(scope.selector, prelude);

            index = readBlock(text, stop + 1, { conditions: scope.conditions, selector }, found);
        } else if (CONDITION_RULES.has(/^@([\w-]+)/.exec(prelude)?.[1].toLowerCase() ?? '')) {
            index = readBlock(text, stop + 1, { conditions: [...scope.conditions, prelude], selector: scope.selector }, found);
        } else {
            index = endOfBlock(text, stop + 1);
        }
    }
    return index;
}

/** A rule inside the rule `parent`: `&` is the parent, and without one the rule applies to what is below it. */
function nest(parent: string, child: string): string {
    return child.includes('&') ? child.replaceAll('&', parent) : `${parent} ${child}`;
}

/** The text with its comments turned into a space, and what is inside a string left as it is. */
function stripComments(css: string): string {
    let text = '';
    let index = 0;

    while (index < css.length) {
        if (css[index] === '/' && css[index + 1] === '*') {
            const end = css.indexOf('*/', index + 2);

            text += ' ';
            index = end === -1 ? css.length : end + 2;
        } else if (css[index] === '"' || css[index] === "'") {
            const end = endOfString(css, index);

            text += css.slice(index, end);
            index = end;
        } else {
            text += css[index++];
        }
    }
    return text;
}

function skipWhitespace(text: string, from: number): number {
    let index = from;

    while (index < text.length && /\s/.test(text[index])) index++;
    return index;
}

/** The index after the string that starts at `from` with its quote, or the end of the text when it is not closed. */
function endOfString(text: string, from: number): number {
    const quote = text[from];
    let index = from + 1;

    while (index < text.length && text[index] !== quote) index += text[index] === '\\' ? 2 : 1;
    return Math.min(index + 1, text.length);
}

/** The index of the `{`, `;` or `}` that ends the statement starting at `from`, outside of strings, parentheses and brackets. */
function endOfStatement(text: string, from: number): number {
    let depth = 0;
    let index = from;

    while (index < text.length) {
        const char = text[index];

        if (char === '"' || char === "'") {
            index = endOfString(text, index);
            continue;
        }
        if (char === '(' || char === '[') depth++;
        else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
        else if (depth === 0 && (char === '{' || char === ';' || char === '}')) break;
        index++;
    }
    return index;
}

/** The index of the `;` or `}` that ends a declaration's value, outside of strings, parentheses, brackets and braces. */
function endOfValue(text: string, from: number): number {
    let depth = 0;
    let index = from;

    while (index < text.length) {
        const char = text[index];

        if (char === '"' || char === "'") {
            index = endOfString(text, index);
            continue;
        }
        if (char === '(' || char === '[' || char === '{') depth++;
        else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
        else if (char === '}' && depth > 0) depth--;
        else if (depth === 0 && (char === ';' || char === '}')) break;
        index++;
    }
    return index;
}

/** The index after the `}` that closes the block whose `{` is just before `from`, or the end of the text. */
function endOfBlock(text: string, from: number): number {
    let depth = 1;
    let index = from;

    while (index < text.length && depth > 0) {
        const char = text[index];

        if (char === '"' || char === "'") {
            index = endOfString(text, index);
            continue;
        }
        if (char === '{') depth++;
        else if (char === '}') depth--;
        index++;
    }
    return index;
}
