import type { TokenHit } from '@ng-prism/mcp';
import type { Hint } from './collect-hints.js';

/** A hint for a hard value, with where the value is: the stylesheet (its index in the styles) and the line in it, from 1. */
export interface TokenHint extends Hint {
    line: number;
    sheet: number;
}

/** The kinds of token a hard value is compared with: a color or a length. The others (fonts, shadows) are no single value a style repeats. */
const COMPARED_KINDS = new Set<string>(['color', 'size']);

/** A group of properties and the tokens that are for them: a spacing token belongs to `padding`, not to `font-size`. */
interface Family {
    name: string;
    /** The properties, lower case, whose values the family's tokens are for. */
    properties: RegExp;
    /** What the name or the section of a token says when it is for these properties. */
    tokens: RegExp;
    /** What the name or the section of such a token does not say: a radius is no border, a letter spacing no spacing, and a spacing, a border or a font size no size. */
    not?: RegExp;
}

/**
 * The families of a length, tried in this order: `border-radius` has to come before the borders. A color belongs to no
 * family, since any color token fits any property; a property that is in none has any token of the value.
 */
const FAMILIES: readonly Family[] = [
    { name: 'type', properties: /^(font|font-size|line-height|letter-spacing)$/, tokens: /font|text|type|line-height|letter/i },
    {
        name: 'spacing',
        properties: /^((margin|padding|inset|scroll-margin|scroll-padding)(-.+)?|gap|row-gap|column-gap|top|right|bottom|left)$/,
        tokens: /spac|gap|gutter|inset|margin|padding/i,
        not: /letter/i
    },
    { name: 'radius', properties: /^border(-[a-z]+)*-radius$/, tokens: /radius|round|corner/i },
    { name: 'border', properties: /^(border|outline)(-.+)?$/, tokens: /border|outline|stroke|ring/i, not: /radius/i },
    {
        name: 'size',
        properties: /^(width|height|(min|max)-.+|flex-basis|block-size|inline-size)$/,
        tokens: /size|width|height|icon|avatar/i,
        not: /spac|border|radius|font|text|type|line-height|letter/i
    }
];

/** A declaration, `padding: 16px 24px`, up to the `;` or `}` that ends it. A selector or an at-rule has a `{` where this needs the end. */
const DECLARATION = /([\w$-]+)\s*:\s*([^;{}]+)(?=[;}])/g;

/** Zero in any unit: `0`, `0px`, `.0`, `+0.0em`. It needs no token. */
const ZERO = /^[+-]?(?:0+\.?0*|\.0+)[a-z%]*$/i;

/** A value followed by a comment that names the SCSS token it stands for (`tokens.$gap`): what plain CSS writes for such a token. */
const ANNOTATED_VALUE = /[^\s:;{}]+\s*\/\*\s*(?:[\w-]+\.)?\$[\w-]+\s*\*\//g;

/** A token with the section it is in. */
interface Candidate {
    token: TokenHit;
    section?: string;
}

/** A hard value as the styles wrote it, with the property it is a part of and its line in the stylesheet. */
interface HardValue {
    property: string;
    value: string;
    line: number;
}

/**
 * For every hard color or size in the styles, the tokens that have the same value and are for the property it is written
 * in: "`16px` is `tokens.$mpg-spacing-small` or `tokens.$mpg-spacing-large` (@acme/ui)". A token is for the properties of
 * a family (see {@link FAMILIES}: `padding` and `gap` are spacing, `font-size` is type, and so on) when its name says so,
 * or its section does where the name says nothing, so that `24px` of a heading is no spacing and the `1px` of a visually hidden class no spacing or
 * border token. Any color token fits any property, and a property of no family takes every token of the value.
 *
 * The section of a token is the description of the last token before it, in the same file of its library, that reads
 * as a heading (it begins with a capital letter and has no full stop, "Spacings"); a heading holds until the next one,
 * and it counts for the token that carries it. It is a fallback: it decides only for a token whose name fits no family,
 * so that a `$spacing-xl` under a "Fonts" heading stays a spacing.
 *
 * A shorthand is read part by part (`24px 28px`), a hard value is named once per family however often it appears, and
 * the hints come in the order the values first appear, each with the line of the first, counted in its stylesheet.
 *
 * A value is hard when it is no `0`, no Sass reference (`$gap`, `tokens.$gap`) and not part of a `var(…)`; colors and
 * sizes are compared by their normalized value (see {@link normalize}), tokens of other kinds are not compared at all.
 * The styles may be SCSS: comments are skipped, and a declaration in a nested rule is read like any other.
 *
 * `scss` says whether the styles are SCSS. Plain CSS cannot use an SCSS token: there, a hint names only the tokens that
 * CSS can use (`var(--gap)`) when the value has such a token, else the value with the SCSS token in a comment after it,
 * which stays with the code when it moves into a `.scss` file of the app. A value written so counts as done.
 */
export function tokenHints(styles: string[], tokens: TokenHit[], { scss }: { scss: boolean }): TokenHint[] {
    const sections = sectionsOf(tokens);
    const byValue = new Map<string, Candidate[]>();

    tokens.forEach((token, index) => {
        if (!COMPARED_KINDS.has(token.kind)) return;

        const key = normalize(token.value);

        byValue.set(key, [...(byValue.get(key) ?? []), { token, section: sections[index] }]);
    });

    const hints: TokenHint[] = [];
    const seen = new Set<string>();

    styles.forEach((stylesheet, sheet) => {
        for (const { property, value, line } of hardValues(scss ? stylesheet : stylesheet.replace(ANNOTATED_VALUE, blank))) {
            const key = normalize(value);
            const family = FAMILIES.find(({ properties }) => properties.test(property.toLowerCase()));
            const matching = (byValue.get(key) ?? []).filter(({ token, section }) => token.kind === 'color' || family === undefined || isFor(family, token, section));

            if (matching.length === 0) continue;

            const group = `${matching.some(({ token }) => token.kind === 'color') ? 'color' : (family?.name ?? 'other')}\n${key}`;

            if (seen.has(group)) continue;
            seen.add(group);

            const tokensOfValue = matching.map(({ token }) => token);

            hints.push({ kind: 'token', message: scss ? `\`${value}\` is ${describe(tokensOfValue)}` : inPlainCss(value, tokensOfValue), line, sheet });
        }
    });
    return hints;
}

/**
 * The section of each token, parallel to `tokens`: the last description before it, in the same file of the same library,
 * that reads as a heading, the token's own included; none before the first. It is read over the tokens of every kind,
 * since a heading may sit on a font or a shadow.
 */
function sectionsOf(tokens: TokenHit[]): (string | undefined)[] {
    const current = new Map<string, string>();

    return tokens.map(({ library, file, description }) => {
        const key = `${library}\n${file}`;

        if (typeof description === 'string' && /^\p{Lu}[^.]*$/u.test(description.trim())) current.set(key, description.trim());
        return current.get(key);
    });
}

/** Whether the token is for the family: by its name when that fits a family, else by its section. */
function isFor(family: Family, { name }: TokenHit, section: string | undefined): boolean {
    const text = FAMILIES.some((candidate) => says(candidate, name)) ? name : section;

    return text !== undefined && says(family, text);
}

/** Whether a name or a section reads as for the family: it has what the family's tokens say and nothing that the family leaves out. */
function says({ tokens, not }: Family, text: string): boolean {
    return tokens.test(text) && (not === undefined || !not.test(text));
}

/** The hard values of a stylesheet as written, in order, the same one more than once. */
function hardValues(stylesheet: string): HardValue[] {
    const withoutComments = stylesheet.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[^:])\/\/.*$/gm, '$1');
    const values: HardValue[] = [];
    let line = 1;
    let from = 0;

    for (const match of withoutComments.matchAll(DECLARATION)) {
        // A comment is blanked and not cut out, so that the line breaks in it still count.
        line += (withoutComments.slice(from, match.index).match(/\r\n|\r|\n/g) ?? []).length;
        from = match.index;
        values.push(
            ...splitValue(match[2])
                .filter(isHard)
                .map((value) => ({ property: match[1], value, line }))
        );
    }
    return values;
}

/** The text with every character but the line breaks as a space: the place of a comment or an annotated value, with the lines it spans. */
function blank(text: string): string {
    return text.replace(/[^\r\n]/g, ' ');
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

/** The hint for a value of plain CSS: the tokens CSS can use when there are such, else the value with each SCSS token in a comment. */
function inPlainCss(value: string, tokens: TokenHit[]): string {
    const css = tokens.filter(({ usage }) => usage.startsWith('var('));

    if (css.length > 0) return `\`${value}\` is ${describe(css)}`;

    const byLibrary = new Map<string, string[]>();

    for (const { library, usage } of tokens) {
        const written = `\`${value} /* ${usage} */\``;
        const usages = byLibrary.get(library) ?? [];

        if (!usages.includes(written)) usages.push(written);
        byLibrary.set(library, usages);
    }
    return `\`${value}\` is a token of SCSS, which plain CSS cannot use: write ${[...byLibrary].map(([library, usages]) => `${usages.join(' or ')} (${library})`).join(' or ')}`;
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
