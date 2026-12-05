/** Something in a stylesheet that only SCSS knows: what it is, as written, and its line in the stylesheet, from 1. */
export interface ScssConstruct {
    text: string;
    line: number;
}

/** An at-rule that only Sass has. `@import` is CSS too, unless it loads a Sass file (see `IMPORT`). */
const SASS_AT_RULE = /@(?:use|forward|mixin|include)\b/;

/** An `@import` of a file by its name, `@import 'tokens'`: CSS imports `url(…)` or a `.css` file. */
const IMPORT = /@import\s+(['"])([^'"]*)\1/;

/** A Sass variable, with its namespace when it has one (`tokens.$gap`), or an interpolation `#{…}`. */
const VARIABLE = /(?:[a-zA-Z_][\w-]*\.)?\$[a-zA-Z_][\w-]*|#\{/;

/**
 * What only SCSS knows in a stylesheet that the browser takes as plain CSS: `@use`, `@forward`, `@mixin`, `@include`,
 * an `@import` of a Sass file, a variable (`$gap`, `tokens.$gap`) and an interpolation (`#{…}`). The first one of each
 * line, in order. Comments and the inside of strings are skipped, so `content: '$5'` and the `$=` of an attribute
 * selector are no variable.
 */
export function scssInCss(styles: string): ScssConstruct[] {
    const found: ScssConstruct[] = [];

    withoutCommentsAndStrings(styles)
        .split('\n')
        .forEach((line, index) => {
            const original = styles.split('\n')[index] ?? '';
            const atRule = SASS_AT_RULE.exec(line);
            const imported = IMPORT.exec(original);
            const variable = VARIABLE.exec(line);
            const candidates = [
                ...(atRule === null ? [] : [{ text: atRule[0], at: atRule.index }]),
                ...(imported === null || /\.css$/i.test(imported[2]) || !/@import\b/.test(line) ? [] : [{ text: imported[0], at: imported.index }]),
                ...(variable === null ? [] : [{ text: variable[0], at: variable.index }])
            ].sort((a, b) => a.at - b.at);

            if (candidates.length > 0) found.push({ text: candidates[0].text, line: index + 1 });
        });
    return found;
}

/**
 * The stylesheet with every comment and the content of every string replaced by spaces, the line breaks kept, so that a
 * line and a column stay those of the stylesheet. `//` comments are SCSS, and in plain CSS a `//` is no comment, but
 * skipping one here only means that what follows it is not searched.
 */
function withoutCommentsAndStrings(styles: string): string {
    let out = '';
    let quote: string | undefined;
    let i = 0;

    while (i < styles.length) {
        const char = styles[i];

        if (quote !== undefined) {
            if (char === '\\' && i + 1 < styles.length) {
                out += styles[i + 1] === '\n' ? ' \n' : '  ';
                i += 2;
                continue;
            }
            if (char === quote) quote = undefined;
            out += char === "'" || char === '"' || char === '\n' ? char : ' ';
            i += 1;
            continue;
        }
        if (char === '/' && styles[i + 1] === '*') {
            const end = styles.indexOf('*/', i + 2);
            const comment = end === -1 ? styles.slice(i) : styles.slice(i, end + 2);

            out += comment.replace(/[^\n]/g, ' ');
            i += comment.length;
            continue;
        }
        if (char === '/' && styles[i + 1] === '/' && styles[i - 1] !== ':') {
            const end = styles.indexOf('\n', i);
            const comment = end === -1 ? styles.slice(i) : styles.slice(i, end);

            out += ' '.repeat(comment.length);
            i += comment.length;
            continue;
        }
        if (char === '"' || char === "'") quote = char;
        out += char;
        i += 1;
    }
    return out;
}
