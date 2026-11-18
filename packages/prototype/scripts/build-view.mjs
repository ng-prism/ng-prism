#!/usr/bin/env node
/**
 * Runs last in the build of @ng-prism/prototype: bundles the view of the chat, `src/view/main.ts`, into
 * `dist/view/view.js`, which the server inlines into the page of its MCP App (src/view-html.ts).
 *
 * One classic script (IIFE), minified, for ES2022 browsers, with `@modelcontextprotocol/ext-apps` and everything the
 * view imports in it: the page loads nothing from anywhere. The view's stylesheets come in as strings (`import css
 * from './view.css'`), which the view puts into the page itself.
 */
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const PACKAGE_ROOT = fileURLToPath(new URL('../', import.meta.url));

await build({
    entryPoints: ['src/view/main.ts'],
    outfile: 'dist/view/view.js',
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
});
console.log('build-view: dist/view/view.js bundled');
