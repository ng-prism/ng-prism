/**
 * The document of the stage, the iframe a prototype runs in: the view writes it into its stage (src/view/stage.ts), and
 * the server into the stage of a preview (src/preview/render-preview.ts), so that a preview runs in the same document,
 * under the same policy, as the prototype in the chat. Both sides import this file, so it imports nothing.
 */

/**
 * The policy of the stage: nothing it may load from the network, whatever the host's policy is (Claude Desktop sets
 * none that restricts a view), so that the code of a prototype, which runs in one document with the page of a frame,
 * can send nothing of it off the machine. Scripts and styles run inline, as the stage runs them (stage-runner.ts);
 * images and media only as `data:` and `blob:`, fonts as `data:`; no requests, no forms, no `<base>`. The view's own
 * `frame-src 'none'` (src/view-html.ts) keeps the stage from navigating itself to an address.
 */
export const STAGE_CSP =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

/**
 * The document of the stage: its policy ({@link STAGE_CSP}) first, and its own script, `runner` (the bundled
 * stage-runner.ts), at the end of the body, which then exists, and which the mount empties. What would end the script
 * element early is masked, as in the view's page (src/view-html.ts): `</script` as `<\/script` and `<!--` as
 * `<\x21--`, the same in a string, a regular expression or a template literal.
 */
export function stageDocument(runner: string): string {
    return [
        '<!doctype html>',
        '<html lang="en">',
        '<head>',
        '<meta charset="utf-8">',
        `<meta http-equiv="Content-Security-Policy" content="${STAGE_CSP}">`,
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '</head>',
        '<body>',
        `<script>${runner.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\x21--')}</script>`,
        '</body>',
        '</html>'
    ].join('\n');
}
