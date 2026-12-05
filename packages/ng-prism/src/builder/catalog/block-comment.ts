/**
 * The text of a block comment, as it is written, with its marks: without them and the stars that start its lines, and
 * without blank lines at either end. `undefined` when nothing is left, as in an empty comment.
 */
export function blockCommentText(comment: string): string | undefined {
    const text = comment
        .split('\n')
        .map((line) =>
            line
                .trim()
                .replace(/^\/\*+/, '')
                .replace(/\*+\/$/, '')
                .replace(/^\*+ ?/, '')
                .trim()
        )
        .join('\n')
        .trim();

    return text === '' ? undefined : text;
}
