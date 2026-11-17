#!/usr/bin/env node
/**
 * Runs after `ngc` in the build of @ng-prism/prototype: bundles what the package takes from @ng-prism/core into
 * `dist/bin.js` and `dist/index.js`.
 *
 * An app that runs the server has no @ng-prism/core: it is only an optional peer, because as a real dependency it would
 * pull its own peers (ngx-highlightjs, the Angular devkit) into an Angular 20 app, where npm can fail on them. So
 * everything the server needs from the core, such as the app scan, goes into the two entry files, and every other bare
 * import stays as it is: `typescript`, `@angular/compiler-cli` and the rest come from the app or from the package's
 * own dependencies at runtime, never from a copy in the bundle. The files the entry reaches by a relative path are
 * bundled with it, so each entry is one file.
 *
 * An entry that `ngc` did not write is skipped: `dist/bin.js` exists once the server has a `bin.ts`.
 */
import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ENTRIES = ['bin.js', 'index.js'];

// esbuild names each bundled file in a comment, relative to this folder: from the workspace root, that is
// `packages/ng-prism/dist/…`, and not a path that goes up to `/Users/…` from wherever the release was built.
const WORKSPACE_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** Bundles the core, leaves every other package, built-in or not, to be imported when the file runs. */
const coreOnly = {
    name: 'core-only',
    setup(esbuild) {
        esbuild.onResolve({ filter: /^[^./]/ }, ({ path }) => {
            // The entry point itself is an absolute path, and on Windows one that starts with a drive letter.
            if (isAbsolute(path) || path === '@ng-prism/core' || path.startsWith('@ng-prism/core/')) return undefined;
            return { path, external: true };
        });
    }
};

for (const name of ENTRIES) {
    const entry = fileURLToPath(new URL(`../dist/${name}`, import.meta.url));

    if (!existsSync(entry)) {
        console.log(`bundle-dist: dist/${name} is not built, skipped`);
        continue;
    }

    await build({
        entryPoints: [entry],
        outfile: entry,
        absWorkingDir: WORKSPACE_ROOT,
        allowOverwrite: true,
        bundle: true,
        format: 'esm',
        platform: 'node',
        target: 'node22',
        plugins: [coreOnly],
        logLevel: 'warning'
    });
    console.log(`bundle-dist: dist/${name} bundled`);
}
