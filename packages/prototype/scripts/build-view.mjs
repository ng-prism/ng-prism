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
 *
 * The script of the stage is written to `dist/view/stage-runner.js` as well, as the view has it: the server writes it
 * into the stage of a preview (src/preview/render-preview.ts), which so runs the same stage as the chat.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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

/** The scripts bundled for `?script`, by the absolute path of their source. */
const scripts = new Map();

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

            scripts.set(path, result.outputFiles[0].text);
            return {
                contents: result.outputFiles[0].text,
                loader: 'text',
                watchFiles: Object.keys(result.metafile.inputs).map((input) => join(PACKAGE_ROOT, input))
            };
        });
    }
};

/** The packages of the MCP SDK that ext-apps imports. */
const SDK_FILE = /[\\/]@modelcontextprotocol[\\/](?:client|core)[\\/]/;

/**
 * Leaves out of the view what it never runs, which took half of it (684 → 343 KiB):
 *
 * - A second `@modelcontextprotocol/core`: ext-apps imports the one at the top of `node_modules`, the client its own,
 *   of another version, in its folder. Both resolve to the client's.
 * - zod's locales: ext-apps uses zod's namespace object, which carries `locales` with every language. Nothing reads
 *   them; zod's English messages come from `locales/en.js` itself.
 * - What the view's one import of the client, `Protocol`, does not reach (OAuth, the transports): the client and core
 *   say nothing about side effects, so esbuild keeps every module they import. Their modules count as free of them.
 */
const slimSdkPlugin = {
    name: 'slim-sdk',
    setup(context) {
        let clientDir;

        context.onResolve({ filter: /.*/ }, async (args) => {
            if (args.pluginData === 'slim-sdk') return undefined;
            if (/[\\/]zod[\\/]/.test(args.importer) && /\/locales\/index\.js$/.test(args.path)) return { path: 'zod-locales', namespace: 'slim-sdk' };

            const core = args.path === '@modelcontextprotocol/core';
            const sdk = core || args.path.startsWith('@modelcontextprotocol/client') || SDK_FILE.test(args.importer);

            if (!sdk) return undefined;
            if (core && clientDir === undefined) {
                const client = await context.resolve('@modelcontextprotocol/client', { kind: 'import-statement', resolveDir: PACKAGE_ROOT, pluginData: 'slim-sdk' });

                clientDir = dirname(client.path);
            }

            const resolved = await context.resolve(args.path, {
                kind: args.kind,
                importer: args.importer,
                resolveDir: core ? clientDir : args.resolveDir,
                pluginData: 'slim-sdk'
            });

            if (resolved.errors.length > 0) return { errors: resolved.errors };
            return {
                path: resolved.path,
                namespace: resolved.namespace,
                external: resolved.external,
                sideEffects: SDK_FILE.test(resolved.path) ? false : resolved.sideEffects
            };
        });
        context.onLoad({ filter: /.*/, namespace: 'slim-sdk' }, () => ({ contents: 'export {};', loader: 'js' }));
    }
};

const { metafile } = await build({
    ...OPTIONS,
    entryPoints: ['src/view/main.ts'],
    outfile: 'dist/view/view.js',
    metafile: true,
    plugins: [scriptPlugin, slimSdkPlugin]
});
const bytes = Object.values(metafile.outputs).reduce((sum, output) => sum + output.bytes, 0);

console.log(`build-view: dist/view/view.js bundled (${Math.ceil(bytes / 1024)} KiB)`);

const runner = scripts.get(join(PACKAGE_ROOT, 'src/view/stage-runner.ts'));

if (runner === undefined) throw new Error('build-view: the view bundled no script of the stage (src/view/stage-runner.ts?script), which previews need.');
writeFileSync(join(PACKAGE_ROOT, 'dist/view/stage-runner.js'), runner);
console.log(`build-view: dist/view/stage-runner.js written (${Math.ceil(Buffer.byteLength(runner) / 1024)} KiB)`);
