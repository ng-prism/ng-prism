import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Something about the app or its setup that the developer has to fix, such as an Angular that is too old or a builder
 * that is not supported. The message says what and how, so that the server can hand it to the user as it is.
 */
export class PrototypeSetupError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'PrototypeSetupError';
    }
}

/** The build target of an Angular CLI application, with every path made absolute. */
export interface AngularProject {
    /** The folder of `angular.json`. */
    root: string;
    /** The name of the project in `angular.json`. */
    name: string;
    sourceRoot: string;
    /** The `tsConfig` of the build target. */
    tsConfig: string;
    /** The global stylesheets of the build target that are loaded with the page, in the order given. */
    styles: string[];
    /** `stylePreprocessorOptions.includePaths` of the build target. */
    includePaths: string[];
    inlineStyleLanguage: 'css' | 'scss' | 'sass' | 'less';
    /** Whether `zone.js` is among the `polyfills`, which means the app runs with zone-based change detection. */
    zone: boolean;
}

/** The builders whose options this reads. They share the options it needs: `styles`, `polyfills`, `tsConfig` and more. */
const BUILDERS = [
    '@angular/build:application',
    '@angular-devkit/build-angular:application',
    '@angular-devkit/build-angular:browser',
    '@angular-devkit/build-angular:browser-esbuild'
];

const STYLE_LANGUAGES: readonly string[] = ['css', 'scss', 'sass', 'less'];

type JsonObject = Record<string, unknown>;

/**
 * The application of an Angular CLI workspace that the server prototypes in: `project` if given, else the only one with
 * `projectType: "application"`. Reads the `options` of its build target, not those of its configurations.
 *
 * @throws PrototypeSetupError when the folder is no Angular CLI workspace, names no single application or builds it
 *         with a builder this does not know.
 */
export function readAngularProject(root: string, project?: string): AngularProject {
    const workspaceRoot = resolve(root);
    const file = join(workspaceRoot, 'angular.json');

    if (!existsSync(file)) {
        throw new PrototypeSetupError(
            existsSync(join(workspaceRoot, 'nx.json'))
                ? `Nx workspaces are not supported yet (planned after 22.10): ng-prism-prototype runs in an Angular CLI workspace, with an angular.json at ${workspaceRoot}.`
                : `ng-prism-prototype runs in an Angular CLI workspace, and ${workspaceRoot} has no angular.json. Start it in the folder of the app, or pass --root <folder of the app>.`
        );
    }

    const projects = objectOrEmpty(objectOrEmpty(readJson(file))['projects']);
    const name = chooseApplication(projects, project);
    const config = projects[name] as JsonObject;
    const build = objectOrEmpty(config['architect'] ?? config['targets'])['build'];

    if (!isObject(build)) {
        throw new PrototypeSetupError(`The project ${name} has no build target in angular.json, so ng-prism-prototype cannot tell how the app is built.`);
    }

    const builder = build['builder'] ?? build['executor'];

    if (typeof builder !== 'string' || !BUILDERS.includes(builder)) {
        throw new PrototypeSetupError(
            `The build target of ${name} uses ${typeof builder === 'string' ? builder : 'no builder'}, which ng-prism-prototype does not support: it reads the options of ${BUILDERS.join(', ')}.`
        );
    }

    const options = objectOrEmpty(build['options']);
    const tsConfig = options['tsConfig'];

    if (typeof tsConfig !== 'string' || tsConfig === '') {
        throw new PrototypeSetupError(`The build target of ${name} has no tsConfig option, so ng-prism-prototype cannot tell how to compile the app's code.`);
    }

    const sourceRoot = typeof config['sourceRoot'] === 'string' ? config['sourceRoot'] : join(typeof config['root'] === 'string' ? config['root'] : '', 'src');
    const inlineStyleLanguage = options['inlineStyleLanguage'];

    return {
        root: workspaceRoot,
        name,
        sourceRoot: resolve(workspaceRoot, sourceRoot),
        tsConfig: resolve(workspaceRoot, tsConfig),
        styles: arrayOrEmpty(options['styles']).flatMap((style) => styleInput(style, workspaceRoot)),
        includePaths: strings(objectOrEmpty(options['stylePreprocessorOptions'])['includePaths']).map((path) => resolve(workspaceRoot, path)),
        inlineStyleLanguage:
            typeof inlineStyleLanguage === 'string' && STYLE_LANGUAGES.includes(inlineStyleLanguage)
                ? (inlineStyleLanguage as AngularProject['inlineStyleLanguage'])
                : 'css',
        zone: strings(options['polyfills']).includes('zone.js')
    };
}

/** The stylesheet of an entry of `styles`, a path or `{ input }`, as a list: empty for one that is loaded on demand. */
function styleInput(style: unknown, workspaceRoot: string): string[] {
    // A bundle with `inject: false` is loaded by name when something asks for it, not with the page.
    const input = typeof style === 'string' ? style : isObject(style) && style['inject'] !== false ? style['input'] : undefined;

    return typeof input === 'string' ? [resolve(workspaceRoot, input)] : [];
}

/** The name of the application to read: the one asked for, else the only one. */
function chooseApplication(projects: JsonObject, requested: string | undefined): string {
    const names = Object.keys(projects).sort();
    const applications = names.filter((name) => objectOrEmpty(projects[name])['projectType'] === 'application');

    if (requested !== undefined) {
        if (!isObject(projects[requested])) {
            throw new PrototypeSetupError(`angular.json has no project ${requested}. Its projects are: ${names.join(', ')}.`);
        }
        if (!applications.includes(requested)) {
            throw new PrototypeSetupError(
                `${requested} is no application (its projectType is not "application"). The applications of angular.json are: ${applications.join(', ')}.`
            );
        }
        return requested;
    }

    if (applications.length === 0) {
        throw new PrototypeSetupError('angular.json has no application (no project with projectType "application"), so there is nothing to prototype in.');
    }
    if (applications.length > 1) {
        throw new PrototypeSetupError(`angular.json has more than one application. Pass --project <name> to choose one of: ${applications.join(', ')}.`);
    }
    return applications[0];
}

function readJson(file: string): unknown {
    try {
        return JSON.parse(readFileSync(file, 'utf-8'));
    } catch (error) {
        throw new PrototypeSetupError(`${file} is not valid JSON (${error instanceof Error ? error.message : String(error)}).`);
    }
}

function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function objectOrEmpty(value: unknown): JsonObject {
    return isObject(value) ? value : {};
}

function arrayOrEmpty(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

/** The strings of an array, or the one string if it is no array: `polyfills` may be either. */
function strings(value: unknown): string[] {
    return (Array.isArray(value) ? value : [value]).filter((entry): entry is string => typeof entry === 'string');
}
