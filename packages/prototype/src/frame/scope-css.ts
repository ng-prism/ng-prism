/** At-rules whose block holds style rules, which are scoped like those at the top. Any other block is left as it is. */
const GROUPING_RULES = new Set(['media', 'supports', 'layer', 'container', 'document', 'starting-style']);

/** A compound that stands for the root of the page: `:root`, `html` or `body`, alone or qualified (`body.dark`). */
const ROOT_COMPOUND = /^(?::root|html|body)(?![\w-]|\\)/i;

/** `:root` at the start of the text, as a whole pseudo-class. */
const ROOT_PSEUDO = /^:root(?![\w-]|\\|\()/i;

/**
 * Scopes the CSS of a lifted page under `scope`, the class of the element that stands in for the page's `html` and
 * `body` in the view (the frame's root element, a `div` that carries their classes and attributes). Each selector keeps
 * the specificity it had in the page, so that the styles of a prototype in the frame win over the page's where they
 * would in the app: `.list[_ngcontent-a]` of a component wins over `.jh ul` there, and would not over `.ngp-frame .jh ul`.
 *
 * - A selector of the root (`:root`, `html`, `body`, also qualified and chained: `html.dark > body`) becomes the
 *   scope with the qualifiers, `html` and `body` each as much as an element's name, `:root` as a class:
 *   `body{margin:0}` → `div:where(.ngp-frame){margin:0}`, `body.dark .card` → `div:where(.ngp-frame).dark .card`,
 *   `:root{}` → `.ngp-frame{}`.
 * - Any other selector goes below the scope, which adds nothing to it: `.card` → `:where(.ngp-frame) .card`. One whose
 *   first compound names no element may have meant the root, as `.mat-typography h1` means a class of `body`: it
 *   matches the scope itself as well, `:where(.ngp-frame) .mat-typography h1, :where(.ngp-frame).mat-typography h1`.
 *
 * The style rules inside `@media`, `@supports`, `@layer`, `@container` and `@starting-style` are scoped the same way;
 * other at-rules (`@font-face`, `@keyframes`, statements such as `@layer a, b;`) and the declarations of a rule, rules
 * nested in it included, are kept as they are. Strings, comments and `url()` are read past, whatever they hold.
 */
export function scopeCss(css: string, scope: '.ngp-frame'): string {
    return scopeRules(css, scope);
}

function scopeRules(css: string, scope: string): string {
    let out = '';
    let index = 0;

    while (index < css.length) {
        const start = index;
        const stop = findStop(css, index);

        if (stop === css.length || css[stop] !== '{') {
            // A statement (`@layer a, b;`), whitespace or a comment at the end, or a stray `}`: kept as it is.
            index = Math.min(stop + 1, css.length);
            out += css.slice(start, index);
            continue;
        }

        const close = matchingBrace(css, stop);
        const prelude = css.slice(start, stop);
        const body = css.slice(stop + 1, close);
        const leading = /^(?:\s|\/\*[\s\S]*?\*\/)*/.exec(prelude)?.[0] ?? '';
        const head = prelude.slice(leading.length);

        if (head.startsWith('@')) {
            const name = /^@(?:-[a-z]+-)?([\w-]+)/i.exec(head)?.[1]?.toLowerCase() ?? '';

            out += `${prelude}{${GROUPING_RULES.has(name) ? scopeRules(body, scope) : body}}`;
        } else {
            out += `${leading}${scopeSelectorList(head, scope)}{${body}}`;
        }
        index = close + 1;
    }
    return out;
}

/** Scopes each selector of a list, keeping the whitespace around each. */
function scopeSelectorList(list: string, scope: string): string {
    return splitTopLevel(list, ',')
        .map((part) => {
            const selector = part.trim();

            if (selector === '') return part;

            const before = part.slice(0, part.indexOf(selector));
            const after = part.slice(part.indexOf(selector) + selector.length);

            return before + scopeSelector(selector, scope).join(', ') + after;
        })
        .join(',');
}

/** The selectors that `selector` becomes below `scope`: one, or two when its first compound may be the root. */
function scopeSelector(selector: string, scope: string): string[] {
    const parts = compounds(selector);
    let roots = 0;

    while (roots < parts.length && ROOT_COMPOUND.test(parts[roots].compound) && (roots === 0 || isDescendant(parts[roots - 1].combinator))) roots += 1;

    if (roots > 0) {
        let names = 0;
        let rootPseudos = 0;
        const qualifiers = parts
            .slice(0, roots)
            .map(({ compound }) => {
                if (!ROOT_PSEUDO.test(compound)) names += 1;

                const qualifier = withoutRootPseudo(compound.replace(ROOT_COMPOUND, ''));

                rootPseudos += qualifier.pseudos + (ROOT_PSEUDO.test(compound) ? 1 : 0);
                return qualifier.compound;
            })
            .join('');

        return [rootOf(scope, names, rootPseudos) + qualifiers + rest(parts, roots - 1)];
    }

    const [first] = parts;
    // Classes, ids, attributes and pseudo-classes may be the root's; an element's name (`div`, `app-root`) is not, nor
    // a namespace or `&`, which would not survive being appended to the scope.
    const mayBeRoot = /^\*?(?:[.#[:]|$)/.test(first.compound);
    const below = `:where(${scope})`;

    if (!mayBeRoot || (parts.length > 1 && !isDescendant(first.combinator))) return [`${below} ${selector}`];
    return [`${below} ${selector}`, below + first.compound.replace(/^\*/, '') + rest(parts, 0)];
}

/**
 * The scope as the page's root, as specific as the compounds it stands for: each `html` or `body` an element's name
 * (the frame's root is a `div`), each `:root` a class.
 */
function rootOf(scope: string, names: number, rootPseudos: number): string {
    const name = names > 0 ? `div${':is(div)'.repeat(names - 1)}` : '';

    return name + (rootPseudos > 0 ? scope + `:is(${scope})`.repeat(rootPseudos - 1) : `:where(${scope})`);
}

/**
 * `compound` of the root without its `:root`, which is always true of the root (at the top level, not in `:not(…)`),
 * and how many it had.
 */
function withoutRootPseudo(compound: string): { compound: string; pseudos: number } {
    let out = '';
    let pseudos = 0;
    let depth = 0;
    let index = 0;

    while (index < compound.length) {
        const char = compound[index];

        if (char === '(') depth += 1;
        else if (char === ')') depth -= 1;
        if (depth === 0 && ROOT_PSEUDO.test(compound.slice(index))) {
            index += ':root'.length;
            pseudos += 1;
            continue;
        }

        const next = skipToken(compound, index);

        out += compound.slice(index, next);
        index = next;
    }
    return { compound: out, pseudos };
}

interface Compound {
    compound: string;
    /** The combinator after the compound, as written (`' '`, `' > '`, `'+'`); empty after the last. */
    combinator: string;
}

/** The text of `parts` after the compound at `index`: its combinator and the compounds that follow. */
function rest(parts: Compound[], index: number): string {
    return parts
        .slice(index)
        .map(({ compound, combinator }, at) => (at === 0 ? combinator : compound + combinator))
        .join('');
}

function isDescendant(combinator: string): boolean {
    const trimmed = combinator.trim();

    return trimmed === '' || trimmed === '>';
}

/** Splits a selector into its compounds and the combinators between them, at the top level only. */
function compounds(selector: string): Compound[] {
    const parts: Compound[] = [];
    let compound = '';
    let combinator = '';
    let index = 0;

    while (index < selector.length) {
        const char = selector[index];

        if (/[\s>+~]/.test(char)) {
            combinator += char;
            index += 1;
            continue;
        }
        if (combinator !== '') {
            parts.push({ compound, combinator });
            compound = '';
            combinator = '';
        }

        const next = char === '(' || char === '[' ? closingOf(selector, index) + 1 : skipToken(selector, index);

        compound += selector.slice(index, next);
        index = next;
    }
    parts.push({ compound, combinator });
    return parts;
}

/** The `)` or `]` that closes the group opened at `open`, groups inside it skipped, or the end of the text. */
function closingOf(text: string, open: number): number {
    let depth = 0;
    let at = open;

    while (at < text.length) {
        const char = text[at];

        if (char === '(' || char === '[') depth += 1;
        else if ((char === ')' || char === ']') && --depth === 0) return at;
        at = skipToken(text, at);
    }
    return text.length;
}

/** Splits `text` at each `separator` outside of parentheses, brackets, strings and comments. */
function splitTopLevel(text: string, separator: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    let index = 0;

    while (index < text.length) {
        const char = text[index];

        if (char === '(' || char === '[') depth += 1;
        else if (char === ')' || char === ']') depth -= 1;
        else if (char === separator && depth === 0) {
            parts.push(text.slice(start, index));
            start = index + 1;
        }
        index = skipToken(text, index);
    }
    parts.push(text.slice(start));
    return parts;
}

/** Where the prelude that starts at `index` ends: at the `{` of its block or the `;` of a statement, else at the end. */
function findStop(css: string, index: number): number {
    let depth = 0;
    let at = index;

    while (at < css.length) {
        const char = css[at];

        if (char === '(' || char === '[') depth += 1;
        else if (char === ')' || char === ']') depth -= 1;
        else if (depth <= 0 && (char === '{' || char === ';' || char === '}')) return at;
        at = skipToken(css, at);
    }
    return css.length;
}

/** The `}` that closes the block whose `{` is at `open`, or the end of the text. */
function matchingBrace(css: string, open: number): number {
    let depth = 0;
    let at = open;

    while (at < css.length) {
        if (css[at] === '{') depth += 1;
        else if (css[at] === '}' && --depth === 0) return at;
        at = skipToken(css, at);
    }
    return css.length;
}

/**
 * The index after the token at `index`: past a whole string, comment, escape or unquoted `url(…)`, else past one
 * character. Whatever these hold (braces, commas, quotes) is no syntax.
 */
function skipToken(text: string, index: number): number {
    const char = text[index];

    if (char === '\\') return Math.min(index + 2, text.length);
    if (char === '"' || char === "'") {
        let at = index + 1;

        while (at < text.length && text[at] !== char) at += text[at] === '\\' ? 2 : 1;
        return Math.min(at + 1, text.length);
    }
    if (char === '/' && text[index + 1] === '*') {
        const end = text.indexOf('*/', index + 2);

        return end === -1 ? text.length : end + 2;
    }

    if ((char === 'u' || char === 'U') && !/[\w-]/.test(text[index - 1] ?? '')) {
        const url = UNQUOTED_URL.exec(text.slice(index, index + 64));

        if (url !== null) {
            const end = text.indexOf(')', index + url[0].length);

            return end === -1 ? text.length : end + 1;
        }
    }
    return index + 1;
}

/** The start of an unquoted `url(…)`, whose address may hold braces and quotes as they are. */
const UNQUOTED_URL = /^url\(\s*(?!["'])/i;
