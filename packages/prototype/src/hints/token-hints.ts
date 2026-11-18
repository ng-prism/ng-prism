import type { TokenHit } from '@ng-prism/mcp';
import type { Hint } from './collect-hints.js';

/** The kinds of token a hard value is compared with: a color or a length. The others (fonts, shadows) are no single value a style repeats. */
const COMPARED_KINDS = new Set<string>(['color', 'size']);

/** A declaration, `padding: 16px 24px`, up to the `;` or `}` that ends it. A selector or an at-rule has a `{` where this needs the end. */
const DECLARATION = /[\w$-]+\s*:\s*([^;{}]+)(?=[;}])/g;

/** Zero in any unit: `0`, `0px`, `.0`, `+0.0em`. It needs no token. */
const ZERO = /^[+-]?(?:0+\.?0*|\.0+)[a-z%]*$/i;

/**
 * For every hard color or size in the styles, the tokens that have the same value: "`16px` is `tokens.$mpg-spacing-small`
 * or `tokens.$mpg-spacing-large` (@acme/ui)". A shorthand is read part by part (`24px 28px`), a hard value is named
 * once however often it appears, and the hints come in the order the values first appear.
 *
 * A value is hard when it is no `0`, no Sass reference (`$gap`, `tokens.$gap`) and not part of a `var(…)`; colors and
 * sizes are compared by their normalized value (see {@link normalize}), tokens of other kinds are not compared at all.
 * The styles may be SCSS: comments are skipped, and a declaration in a nested rule is read like any other.
 */
export function tokenHints(styles: string[], tokens: TokenHit[]): Hint[] {
    const byValue = new Map<string, TokenHit[]>();

    for (const token of tokens.filter(({ kind }) => COMPARED_KINDS.has(kind))) {
        const key = normalize(token.value);

        byValue.set(key, [...(byValue.get(key) ?? []), token]);
    }

    const hints: Hint[] = [];
    const seen = new Set<string>();

    for (const value of styles.flatMap(hardValues)) {
        const key = normalize(value);

        if (seen.has(key)) continue;
        seen.add(key);

        const matching = byValue.get(key);

        if (matching !== undefined) hints.push({ kind: 'token', message: `\`${value}\` is ${describe(matching)}` });
    }
    return hints;
}

/** The hard values of a stylesheet as written, in order, the same one more than once. */
function hardValues(stylesheet: string): string[] {
    const withoutComments = stylesheet.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1');

    return [...withoutComments.matchAll(DECLARATION)].flatMap(([, value]) => splitValue(value).filter(isHard));
}

/** The parts of a declaration's value: split at spaces, commas and slashes, except inside parentheses, where `rgb(0, 85, 255)` and `calc(1px + 2px)` stay one part. */
function splitValue(value: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let part = '';

    for (const char of value) {
        if (char === '(') depth++;
        else if (char === ')') depth = Math.max(depth - 1, 0);

        if (depth === 0 && /[\s,/]/.test(char)) {
            parts.push(part);
            part = '';
        } else {
            part += char;
        }
    }
    return [...parts, part];
}

function isHard(part: string): boolean {
    return part !== '' && !part.startsWith('!') && !/[$"'`]|#\{|var\(/i.test(part) && !ZERO.test(part);
}

/**
 * The value as it is compared: lower case, white space collapsed and dropped around `,`, `(`, `)` and `/`, `.5rem` as
 * `0.5rem`, and a hex color of 3 or 4 digits in its long form (`#05f` as `#0055ff`).
 */
function normalize(value: string): string {
    const compact = value
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .replace(/\s*([,()/])\s*/g, '$1')
        .replace(/(^|[^\w.])\.(\d)/g, (_, before: string, digit: string) => `${before}0.${digit}`);
    const short = /^#([0-9a-f]{3,4})$/.exec(compact);

    return short === null ? compact : `#${[...short[1]].map((digit) => digit + digit).join('')}`;
}

/** The usages of the tokens, grouped by library: `` `tokens.$a` or `tokens.$b` (lib-a) or `var(--c)` (lib-b) ``; a token that several selectors set is named once. */
function describe(tokens: TokenHit[]): string {
    const byLibrary = new Map<string, string[]>();

    for (const { library, usage } of tokens) {
        const usages = byLibrary.get(library) ?? [];

        if (!usages.includes(usage)) usages.push(usage);
        byLibrary.set(library, usages);
    }
    return [...byLibrary].map(([library, usages]) => `${usages.map((usage) => `\`${usage}\``).join(' or ')} (${library})`).join(' or ');
}
