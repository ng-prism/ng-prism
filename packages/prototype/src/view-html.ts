import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Runtime } from './compile/runtime.js';
import { distFile } from './dist-file.js';

/** The resource of the view that shows the prototypes in the chat, which `render_prototype` names in its `_meta`. */
export const VIEW_URI = 'ui://ng-prism/prototype.html';

/** The MIME type of an MCP App's HTML. */
export const VIEW_MIME = 'text/html;profile=mcp-app';

/**
 * The view's own policy, beside the host's: no frame may load an address, so that the stage, an `<iframe srcdoc>` (which
 * loads nothing and is not refused), cannot navigate itself to one and take what a prototype put into the address with
 * it. The stage's own policy closes the rest (see `STAGE_CSP`).
 */
export const VIEW_CSP = "frame-src 'none'";

/**
 * The page of the view: its policy ({@link VIEW_CSP}), the view's script (`dist/view/view.js`, which carries its CSS),
 * and the runtime of the prototypes as text the view hands to its stage, `#prism-runtime` (the script that sets
 * `window.__prism`) and `#prism-runtime-css` (the global styles). Both are inert where they are: a
 * `<script type="text/plain">` runs nothing and a `<style type="text/plain">` styles nothing, so the view is styled by
 * its own CSS only, and the runtime runs in the stage only.
 *
 * What would end an element early is masked, without changing what the code does: `</script` and `<!--` (which can
 * keep a later `</script>` from ending the element) in the scripts, `</style` in the styles.
 */
export function viewHtml(runtime: Pick<Runtime, 'js' | 'css'>, viewScript: string = readViewScript()): string {
    return [
        '<!doctype html>',
        '<html lang="en">',
        '<head>',
        '<meta charset="utf-8">',
        `<meta http-equiv="Content-Security-Policy" content="${VIEW_CSP}">`,
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '<title>ng-prism prototype</title>',
        `<style type="text/plain" id="prism-runtime-css">${maskStyle(runtime.css)}</style>`,
        `<script type="text/plain" id="prism-runtime">${maskScript(runtime.js)}</script>`,
        '</head>',
        '<body>',
        `<script>${maskScript(viewScript)}</script>`,
        '</body>',
        '</html>',
        ''
    ].join('\n');
}

/** The page of the view when the server could not prepare the app: what keeps it from showing prototypes. */
export function unavailableViewHtml(message: string): string {
    return [
        '<!doctype html>',
        '<html lang="en">',
        '<head><meta charset="utf-8"><title>ng-prism prototype</title></head>',
        '<body style="font: 13px/1.5 system-ui, sans-serif; margin: 12px">',
        '<p><strong>ng-prism</strong> cannot show prototypes of this app:</p>',
        `<pre style="white-space: pre-wrap">${escapeHtml(message)}</pre>`,
        '</body>',
        '</html>',
        ''
    ].join('\n');
}

/** The view, as the build bundles it (scripts/build-view.mjs). */
export function readViewScript(): string {
    const file = distFile('view/view.js');

    try {
        return readFileSync(file, 'utf-8');
    } catch (error) {
        throw new Error(
            `${fileURLToPath(file)}, the view of the prototypes, cannot be read (${error instanceof Error ? error.message : String(error)}): build @ng-prism/prototype first (nx build prototype).`
        );
    }
}

/**
 * `</script` as `<\/script` and `<!--` as `<\x21--`: the same in a string, a regular expression or a template literal,
 * where the only text of that kind in code is.
 */
function maskScript(code: string): string {
    return code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\x21--');
}

/** `</style` as `<\/style`: in CSS, `\/` is `/`. */
function maskStyle(css: string): string {
    return css.replace(/<\/(style)/gi, '<\\/$1');
}

function escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
