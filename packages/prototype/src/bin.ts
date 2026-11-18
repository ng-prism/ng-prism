#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createPrototypeServer } from './server.js';

const USAGE =
    'Usage: ng-prism-prototype [--root <dir>] [--project <name>]\n\n' +
    '  --root <dir>       The Angular CLI workspace of the app. Default: the nearest folder from the current one up\n' +
    '                     with an angular.json, else the current directory.\n' +
    '  --project <name>   The application of angular.json to prototype in. Default: the only one.\n';

interface Args {
    root?: string;
    project?: string;
}

/** `--root` and `--project`, each as `--name <value>` or `--name=<value>`. Exits on `--help` and on anything else. */
function parseArgs(args: string[]): Args {
    const parsed: Args = {};

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        const [name, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];

        if (name === '--help' || name === '-h') {
            // stdout belongs to the protocol, even before it starts: the usage goes to stderr as well.
            process.stderr.write(USAGE);
            process.exit(0);
        } else if (name === '--root' || name === '--project') {
            const value = inline ?? args[++i];

            if (value === undefined || value === '') fail(`${name} needs a value.`);
            parsed[name === '--root' ? 'root' : 'project'] = value;
        } else {
            fail(`Unknown argument ${arg}.`);
        }
    }
    return parsed;
}

function fail(message: string): never {
    process.stderr.write(`${message}\n\n${USAGE}`);
    process.exit(1);
}

/** The nearest folder from `from` up that has an angular.json, else `from`: the server then says what is missing. */
function nearestWorkspace(from: string): string {
    for (let dir = resolve(from); ; dir = dirname(dir)) {
        if (existsSync(join(dir, 'angular.json'))) return dir;
        if (dirname(dir) === dir) return resolve(from);
    }
}

/** The version of `@ng-prism/prototype`, from its own package.json, which sits one folder above `dist/` and `src/`. */
function ownVersion(): string {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as { version?: unknown };

    return typeof manifest.version === 'string' ? manifest.version : '0.0.0';
}

const { root, project } = parseArgs(process.argv.slice(2));
const appRoot = root === undefined ? nearestWorkspace(process.cwd()) : resolve(root);

if (!existsSync(appRoot)) fail(`The folder ${appRoot} does not exist.`);

await (await createPrototypeServer({ root: appRoot, project, version: ownVersion() })).connect(new StdioServerTransport());
