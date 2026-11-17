#!/usr/bin/env node
/**
 * Empties `dist/` of @ng-prism/prototype, the first step of its build.
 *
 * `bundle-dist.mjs` writes its bundles over `ngc`'s output, and a compiler that emits only what changed would leave
 * such a bundle in place and never write the entry again. Then the next bundle would be made of the last one, and the
 * core inlined in it would be a version old. Starting from an empty folder makes every build bundle what `ngc` has
 * just written. In node and not as `rm -rf`, so that it runs the same on every platform.
 */
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

rmSync(fileURLToPath(new URL('../dist/', import.meta.url)), { recursive: true, force: true });
