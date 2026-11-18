/** A variable that an SCSS file assigns at its top level. */
export interface ScssVariable {
    /** Without the `$`, as written: `mpg-spacing-small`. */
    name: string;
    /** The comment lines right above the assignment, without their comment marks. */
    description?: string;
}

const VARIABLE = /\$([\w-]+)\s*:/y;
const UNQUOTED_URL = /url\((?!\s*["'])/iy;

/**
 * The variables an SCSS file assigns at its top level, in the order it writes them: not those in a block, which are
 * local, not those it only loads with `@use` or `@forward`, and not those that start with `-` or `_`, which are private
 * to the file. A variable that is assigned twice is listed twice. The value is not read here: Sass has it.
 *
 * A variable's description is the comment right above it, line comments (`//` and `///`) or one block comment, with
 * no blank line between and no code on that line, and only for a variable that starts its line.
 *
 * This is no Sass parser: it follows strings, comments, `url()`, interpolation, parentheses and braces, which is all
 * it takes to find where a statement and a block end.
 */
export function scanScssVariables(source: string): ScssVariable[] {
    const variables: ScssVariable[] = [];
    let index = 0;

    while (index < source.length) {
        index = skipTrivia(source, index);

        if (index >= source.length) break;
        if (source[index] === ';' || source[index] === '}') {
            index++;
            continue;
        }

        const start = index;

        VARIABLE.lastIndex = start;

        const assignment = VARIABLE.exec(source);

        index = endOfStatement(source, start);

        if (assignment !== null && !/^[-_]/.test(assignment[1])) {
            const description = descriptionAbove(source, start);

            variables.push({ name: assignment[1], ...(description !== undefined && { description }) });
        }
    }
    return variables;
}

/** The index after the comment that starts at `index`, line or block, and `index` itself when none does. A line comment ends before its line break. */
function skipComment(source: string, index: number): number {
    if (source[index] !== '/') return index;
    if (source[index + 1] === '*') {
        const end = source.indexOf('*/', index + 2);

        return end === -1 ? source.length : end + 2;
    }
    if (source[index + 1] === '/') {
        const end = source.indexOf('\n', index);

        return end === -1 ? source.length : end;
    }
    return index;
}

/** The index after the string, comment or unquoted `url(…)` that starts at `index`, and `index + 1` when none does. */
function skipToken(source: string, index: number): number {
    const char = source[index];
    const afterComment = skipComment(source, index);

    if (afterComment > index) return afterComment;
    if (char === '"' || char === "'") {
        let end = index + 1;

        while (end < source.length && source[end] !== char) end += source[end] === '\\' ? 2 : 1;
        return Math.min(end + 1, source.length);
    }
    if ((char === 'u' || char === 'U') && !/[\w-]/.test(source[index - 1] ?? ' ')) {
        UNQUOTED_URL.lastIndex = index;

        if (UNQUOTED_URL.test(source)) {
            const end = source.indexOf(')', index);

            return end === -1 ? source.length : end + 1;
        }
    }
    return index + 1;
}

/** The index of the next character that is neither whitespace nor in a comment. */
function skipTrivia(source: string, from: number): number {
    let index = from;

    while (index < source.length) {
        const afterComment = skipComment(source, index);

        if (afterComment > index) index = afterComment;
        else if (/\s/.test(source[index])) index++;
        else break;
    }
    return index;
}

/**
 * The index after the statement that starts at `from`: after its `;`, after its block, or at the `}` that ends the
 * block around it. Interpolation (`#{…}`) and parentheses can hold what would end a statement elsewhere.
 */
function endOfStatement(source: string, from: number): number {
    let depth = 0;
    let index = from;

    while (index < source.length) {
        const next = skipToken(source, index);

        if (next > index + 1) {
            index = next;
            continue;
        }

        const char = source[index];

        if (char === '(' || char === '[') {
            depth++;
        } else if (char === ')' || char === ']') {
            depth = Math.max(0, depth - 1);
        } else if (char === '{') {
            if (source[index - 1] !== '#' && depth === 0) return endOfBlock(source, index + 1);
            depth++;
        } else if (char === '}') {
            if (depth === 0) return index;
            depth--;
        } else if (char === ';' && depth === 0) {
            return index + 1;
        }
        index++;
    }
    return index;
}

/** The index after the `}` that closes the block whose `{` is just before `from`, or the end of the source. */
function endOfBlock(source: string, from: number): number {
    let depth = 1;
    let index = from;

    while (index < source.length && depth > 0) {
        const next = skipToken(source, index);

        if (next > index + 1) {
            index = next;
            continue;
        }
        if (source[index] === '{') depth++;
        else if (source[index] === '}') depth--;
        index++;
    }
    return index;
}

function descriptionAbove(source: string, start: number): string | undefined {
    const lineStart = source.lastIndexOf('\n', start - 1) + 1;

    if (source.slice(lineStart, start).trim() !== '') return undefined;

    const lines = source
        .slice(0, lineStart)
        .split('\n')
        .map((line) => line.trim());

    lines.pop();

    const above = lines[lines.length - 1];

    if (above === undefined) return undefined;
    if (above.startsWith('//')) return joinComment(commentLines(lines));
    if (!above.endsWith('*/')) return undefined;

    // A block comment: up to the line that opens it, which must start with the comment, or the line above is code.
    for (let top = lines.length - 1; top >= 0; top--) {
        if (lines[top].includes('/*')) {
            return lines[top].startsWith('/*')
                ? joinComment(
                      lines.slice(top).map((line) =>
                          line
                              .replace(/^\/\*+/, '')
                              .replace(/\*+\/$/, '')
                              .replace(/^\*+ ?/, '')
                              .trim()
                      )
                  )
                : undefined;
        }
    }
    return undefined;
}

/** The run of `//` lines at the end of `lines`, without their marks (and one space after them). */
function commentLines(lines: readonly string[]): string[] {
    const comment: string[] = [];

    for (let index = lines.length - 1; index >= 0 && lines[index].startsWith('//'); index--) {
        comment.unshift(lines[index].replace(/^\/\/+ ?/, ''));
    }
    return comment;
}

/** The lines of a comment as a text: without blank lines at either end, `undefined` when nothing is left. */
function joinComment(lines: readonly string[]): string | undefined {
    const text = lines.join('\n').trim();

    return text === '' ? undefined : text;
}
