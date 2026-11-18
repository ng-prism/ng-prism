#!/usr/bin/env node
/**
 * Runs last in the build of @ng-prism/prototype: bundles the view of the chat, `src/view/main.ts`, into
 * `dist/view/view.js`, which the server inlines into the page of its MCP App (src/view-html.ts).
 *
 * One classic script (IIFE), minified, for ES2022 browsers, with `@modelcontextprotocol/ext-apps` and everything the
 * view imports in it: the page loads nothing from anywhere. The view's stylesheets come in as strings (`import css
 * from './view.css'`), which the view puts into the page itself. A module imported with `?script` (`import runner from
 * './stage-runner.js?script'`) is bundled on its own the same way and comes in as a string too: the script of the
 * stage, which the view writes into the stage's document.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const PACKAGE_ROOT = fileURLToPath(new URL('../', import.meta.url));

/** What the view and the scripts it hands over are built with alike. */
const OPTIONS = {
    absWorkingDir: PACKAGE_ROOT,
    tsconfig: 'tsconfig.view.json',
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    loader: { '.css': 'text' },
    logLevel: 'warning'
};

/** `./x.js?script` → `x.ts` bundled on its own, as text. */
const scriptPlugin = {
    name: 'script-as-text',
    setup(context) {
        context.onResolve({ filter: /\?script$/ }, ({ path, resolveDir }) => ({
            path: join(resolveDir, path.replace(/\?script$/, '').replace(/\.js$/, '.ts')),
            namespace: 'script-as-text'
        }));
        context.onLoad({ filter: /.*/, namespace: 'script-as-text' }, async ({ path }) => {
            const result = await build({ ...OPTIONS, entryPoints: [path], write: false, metafile: true });

            return {
                contents: result.outputFiles[0].text,
                loader: 'text',
                watchFiles: Object.keys(result.metafile.inputs).map((input) => join(PACKAGE_ROOT, input))
            };
        });
    }
};

await build({
    ...OPTIONS,
    entryPoints: ['src/view/main.ts'],
    outfile: 'dist/view/view.js',
    plugins: [scriptPlugin]
});
console.log('build-view: dist/view/view.js bundled');
