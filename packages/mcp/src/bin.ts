#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.js';

const USAGE = 'Usage: ng-prism-mcp [--root <dir>]\n\n  --root <dir>  The app or workspace to look for catalogs in. Default: the current directory.\n';

/** The folder after `--root` (or in `--root=<dir>`); the current directory without one. Exits on anything else. */
function parseRoot(args: string[]): string {
    let root = process.cwd();

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];

        if (arg === '--help' || arg === '-h') {
            process.stdout.write(USAGE);
            process.exit(0);
        } else if (arg === '--root') {
            const value = args[++i];

            if (value === undefined) fail('--root needs a folder.');
            root = value;
        } else if (arg.startsWith('--root=')) {
            root = arg.slice('--root='.length);
        } else {
            fail(`Unknown argument ${arg}.`);
        }
    }
    return resolve(root);
}

function fail(message: string): never {
    // stdout belongs to the protocol: everything else goes to stderr.
    process.stderr.write(`${message}\n\n${USAGE}`);
    process.exit(1);
}

/** The version of `@ng-prism/mcp`, from its own package.json, which sits one folder above `dist/` and `src/`. */
function ownVersion(): string {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as { version?: unknown };

    return typeof manifest.version === 'string' ? manifest.version : '0.0.0';
}

const root = parseRoot(process.argv.slice(2));

if (!existsSync(root)) fail(`The folder ${root} does not exist.`);

await createServer({ root, version: ownVersion() }).connect(new StdioServerTransport());
