import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PrototypeSetupError } from './angular-project.js';

/** The oldest Angular whose compiler the server drives. */
const MIN_ANGULAR_MAJOR = 20;

/**
 * The part of Babel that the server calls. Typed here and not with `typeof import('@babel/core')`: Babel is not a
 * dependency of this package, it comes from the app's Angular.
 */
export interface BabelCore {
    transformAsync(code: string, options: object): Promise<{ code?: string | null } | null>;
}

/** The compiler of the app with everything that runs it: found in the app's `node_modules`, never shipped with this package. */
export interface Toolchain {
    /** The version of `@angular/core` in the app. */
    angularVersion: string;
    ts: typeof import('typescript');
    ngc: typeof import('@angular/compiler-cli');
    /** The Babel that the linker of `@angular/compiler-cli` needs: the copy of its major, not any copy. */
    babel: BabelCore;
    /** The default export of `@angular/compiler-cli/linker/babel`, a Babel plugin that links partially compiled libraries. */
    linkerPlugin: unknown;
}

/** Where Babel is looked for: next to the compiler, then next to the two builders that bring a copy of their own. */
const BABEL_HOSTS = ['@angular/compiler-cli', '@angular/build', '@angular-devkit/build-angular'];

interface Manifest {
    version?: string;
    dependencies?: Record<string, string>;
}

/**
 * Loads TypeScript, `@angular/compiler-cli`, its linker and the Babel the linker needs from the app in `root`, so that a
 * prototype is compiled by the compiler of the app that it will run in.
 *
 * Babel is taken from where `@angular/compiler-cli` finds it, since the linker fits only the major that package
 * declares. Where that copy is of another major, as when a package manager hoisted another one next to it, the copy of
 * `@angular/build` and then of `@angular-devkit/build-angular` is taken.
 *
 * @throws PrototypeSetupError when a package is missing, Angular is older than 20 or no Babel fits.
 */
export async function loadToolchain(root: string): Promise<Toolchain> {
    const appRoot = resolve(root);
    const appRequire = createRequire(join(appRoot, 'package.json'));
    const angularVersion = readManifest(installedFile(appRequire, '@angular/core', appRoot, '/package.json')).version ?? '';

    if (majorOf(angularVersion) < MIN_ANGULAR_MAJOR) {
        throw new PrototypeSetupError(
            `ng-prism-prototype needs Angular ${MIN_ANGULAR_MAJOR} or later, found ${angularVersion || 'no version'} (@angular/core in ${appRoot}).`
        );
    }

    const ts = appRequire(installedFile(appRequire, 'typescript', appRoot));
    const compilerCli = readManifest(installedFile(appRequire, '@angular/compiler-cli', appRoot, '/package.json'));

    return {
        angularVersion,
        ts,
        ngc: await importFile(appRequire.resolve('@angular/compiler-cli')),
        babel: await loadBabel(appRequire, compilerCli),
        linkerPlugin: (await importFile(appRequire.resolve('@angular/compiler-cli/linker/babel'))).default
    };
}

/** The Babel of the major that the linker of `compilerCli` needs, from the first of {@link BABEL_HOSTS} that has it. */
async function loadBabel(appRequire: NodeRequire, compilerCli: Manifest): Promise<BabelCore> {
    const wanted = compilerCli.dependencies?.['@babel/core'];
    const wantedMajor = wanted === undefined ? undefined : majorOf(wanted);
    const found: string[] = [];

    for (const host of BABEL_HOSTS) {
        const hostRequire = requireFrom(appRequire, host);
        const entry = hostRequire && resolveOrUndefined(hostRequire, '@babel/core');

        if (hostRequire === undefined || entry === undefined) continue;

        const version = readVersion(hostRequire, '@babel/core');

        found.push(`${version ?? 'unknown'} for ${host}`);

        if (wantedMajor !== undefined && majorOf(version ?? '') !== wantedMajor) continue;

        const module = await importFile(entry);
        // A CommonJS Babel (7) comes through `import()` as the `default` export, an ES module one (8) as the module itself.
        const babel = typeof module.transformAsync === 'function' ? module : module.default;

        if (typeof babel?.transformAsync !== 'function') {
            throw new PrototypeSetupError(`The @babel/core ${version} for ${host} has no transformAsync, so it cannot run the Angular linker.`);
        }
        return babel;
    }

    throw new PrototypeSetupError(
        `The Angular linker of @angular/compiler-cli ${compilerCli.version ?? ''} needs @babel/core ${wanted}, and no copy of that major was found` +
            ` (${found.length > 0 ? `found ${found.join(', ')}` : 'no @babel/core at all'}). Run npm install in the app,` +
            ` or add @babel/core@${wanted} to the app's devDependencies.`
    );
}

/** The file that `specifier` + `subpath` is in the app, or the error that says the app has not installed `specifier`. */
function installedFile(appRequire: NodeRequire, specifier: string, appRoot: string, subpath = ''): string {
    try {
        return appRequire.resolve(specifier + subpath);
    } catch {
        throw new PrototypeSetupError(
            `${specifier} is not installed in ${appRoot}: ng-prism-prototype takes the compiler from the app's node_modules. Run npm install in the app first.`
        );
    }
}

/** A `require` that resolves from the folder of an installed package, or `undefined` when the app has not installed it. */
function requireFrom(appRequire: NodeRequire, name: string): NodeRequire | undefined {
    const manifest = resolveOrUndefined(appRequire, `${name}/package.json`);

    return manifest === undefined ? undefined : createRequire(manifest);
}

function resolveOrUndefined(from: NodeRequire, specifier: string): string | undefined {
    try {
        return from.resolve(specifier);
    } catch {
        return undefined;
    }
}

function readVersion(from: NodeRequire, name: string): string | undefined {
    const manifest = resolveOrUndefined(from, `${name}/package.json`);

    return manifest === undefined ? undefined : readManifest(manifest).version;
}

function readManifest(path: string): Manifest {
    return JSON.parse(readFileSync(path, 'utf-8')) as Manifest;
}

async function importFile(path: string): Promise<any> {
    try {
        return await import(pathToFileURL(path).href);
    } catch (error) {
        throw new PrototypeSetupError(`${path} cannot be loaded (${error instanceof Error ? error.message : String(error)}).`);
    }
}

/** The major version of a version or a range such as `^7.17.2`; `0` for what has no number. */
function majorOf(version: string): number {
    const major = /\d+/.exec(version)?.[0];

    return major === undefined ? 0 : Number(major);
}
