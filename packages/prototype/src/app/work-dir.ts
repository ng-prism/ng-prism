import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The folders the server keeps its files in, below `.ng-prism/prototype/` in the app. */
export interface WorkDir {
    /** `.ng-prism/prototype/`. */
    base: string;
    /** The generated sources of a prototype and what the compiler writes for it. */
    work: string;
    /** What the server can build again: compiled library code, styles and the like. */
    cache: string;
    /** The frames the designer took from the running app, saved by name. */
    frames: string;
    /** The profile of the browser that shows the app, which keeps a login. */
    browser: string;
}

/**
 * Creates `.ng-prism/prototype/{work,cache,frames,browser}` in the app at `root`, and a `.gitignore` with `*` in
 * `.ng-prism/`, so that none of it reaches the repository. Safe to run again: nothing in the folders is touched, and
 * neither is a `.gitignore` that is already there.
 */
export function prepareWorkDir(root: string): WorkDir {
    const ngPrism = join(resolve(root), '.ng-prism');
    const base = join(ngPrism, 'prototype');
    const dir: WorkDir = { base, work: join(base, 'work'), cache: join(base, 'cache'), frames: join(base, 'frames'), browser: join(base, 'browser') };

    for (const folder of [dir.work, dir.cache, dir.frames, dir.browser]) mkdirSync(folder, { recursive: true });

    const gitignore = join(ngPrism, '.gitignore');

    if (!existsSync(gitignore)) writeFileSync(gitignore, '*\n');
    return dir;
}
