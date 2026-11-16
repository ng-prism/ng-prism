#!/usr/bin/env node
/**
 * Fails when the Claude Code plugin under `.agents/plugins/claude/` holds a
 * `package.json` or a lockfile.
 *
 * Claude Code runs a dependency install in an installed plugin folder that
 * has both, on every user's machine. The showcase skill's screenshot script
 * imports Playwright, so declaring it there looks like the obvious fix and is
 * the one this check exists for: the script resolves Playwright from the
 * consumer's project instead.
 *
 * Walks the folder instead of asking git, so an untracked file fails
 * `npm run check` before it is committed. Only `node:` modules.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const PLUGIN_DIR = '.agents/plugins/claude';
const FORBIDDEN = new Set(['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb']);

function findForbidden(dir, out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);

        if (entry.isDirectory()) {
            if (entry.name !== 'node_modules') findForbidden(full, out);
        } else if (FORBIDDEN.has(entry.name)) {
            out.push(full);
        }
    }

    return out;
}

const found = findForbidden(PLUGIN_DIR);

if (found.length > 0) {
    console.error(
        `${found.join('\n')}\n\n` +
            `The Claude Code plugin under ${PLUGIN_DIR}/ must not contain a package.json or a lockfile: ` +
            'Claude Code would run a dependency install in it on every user machine (AGENTS.md › Architecture).'
    );
    process.exit(1);
}
