#!/usr/bin/env node
/**
 * Runs after `ngc` in the build of @ng-prism/prototype: bundles what the package takes from @ng-prism/core into
 * `dist/bin.js`, `dist/index.js` and `dist/app-scan-worker.js`, the worker that runs the core's app scan.
 *
 * An app that runs the server has no @ng-prism/core: it is only an optional peer, because as a real dependency it would
 * pull its own peers (ngx-highlightjs, the Angular devkit) into an Angular 20 app, where npm can fail on them. So
 * everything the server needs from the core, such as the app scan, goes into the two entry files, and every other bare
 * import stays as it is: `typescript`, `@angular/compiler-cli` and the rest come from the app or from the package's
 * own dependencies at runtime, never from a copy in the bundle. The files the entry reaches by a relative path are
 * bundled with it, so each entry is one file.
 *
 * It bundles fresh output of `ngc` and nothing else. The bundle is written over the entry, so running it again would
 * bundle the bundle and keep an old copy of the core in it, however much the core changed meanwhile. The build empties
 * `dist/` first (clean-dist.mjs), and a file that carries the banner of an earlier run is refused here, so that a
 * stale bundle fails the build instead of being published.
 *
 * An entry that `ngc` did not write is skipped.
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ENTRIES = ['bin.js', 'index.js', 'app-scan-worker.js'];

/** First line of a bundle after the shebang, which tells a later run that the file is no `ngc` output any more. */
const BANNER = '// Bundled by packages/prototype/scripts/bundle-dist.mjs: the core of @ng-prism is inlined.';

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

    if (readFileSync(entry, 'utf-8').includes(BANNER)) {
        throw new Error(`bundle-dist: dist/${name} is bundled already and would keep an old copy of the core: empty dist/ and run ngc again (nx build prototype does).`);
    }

    await build({
        entryPoints: [entry],
        outfile: entry,
        banner: { js: BANNER },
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
