import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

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
    /** The language of the inline `styles` of the app's components: the build target's `inlineStyleLanguage`, `css` by default. */
    inlineStyleLanguage: StyleLanguage;
    /**
     * The language of the inline `styles` of a prototype: the build target's `inlineStyleLanguage` when it sets one, else
     * `scss` or `sass` when the component schematic of angular.json (the project's, else the workspace's) writes component
     * stylesheets in it, else `css`. An app whose developers write their styles in `.scss` files and set no inline style
     * language gets prototypes in SCSS, whose styles move into a component's `.scss` file; its own components keep
     * `inlineStyleLanguage`.
     */
    prototypeStyleLanguage: StyleLanguage;
    /**
     * The `polyfills` of the build target, in order, as the Angular CLI takes them: an entry with an extension that names
     * a file of the workspace as the file's absolute path, any other entry (`zone.js`, `@angular/localize/init`) as the
     * package it names. Whether the app runs with zone.js is up to them (see `Runtime.zone`).
     */
    polyfills: string[];
}

/** The builders whose options this reads. They share the options it needs: `styles`, `polyfills`, `tsConfig` and more. */
const BUILDERS = [
    '@angular/build:application',
    '@angular-devkit/build-angular:application',
    '@angular-devkit/build-angular:browser',
    '@angular-devkit/build-angular:browser-esbuild'
];

/** A language of component styles that the Angular CLI compiles. */
export type StyleLanguage = 'css' | 'scss' | 'sass' | 'less';

const STYLE_LANGUAGES: readonly string[] = ['css', 'scss', 'sass', 'less'];

/** The schematic whose `style` option says in which language the app writes the stylesheets of its components. */
const COMPONENT_SCHEMATIC = '@schematics/angular:component';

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

    const workspace = objectOrEmpty(readJson(file));
    const projects = objectOrEmpty(workspace['projects']);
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
    const inlineStyleLanguage = styleLanguage(options['inlineStyleLanguage']);

    return {
        root: workspaceRoot,
        name,
        sourceRoot: resolve(workspaceRoot, sourceRoot),
        tsConfig: resolve(workspaceRoot, tsConfig),
        styles: arrayOrEmpty(options['styles']).flatMap((style) => styleInput(style, workspaceRoot)),
        includePaths: strings(objectOrEmpty(options['stylePreprocessorOptions'])['includePaths']).map((path) => resolve(workspaceRoot, path)),
        inlineStyleLanguage: inlineStyleLanguage ?? 'css',
        prototypeStyleLanguage: inlineStyleLanguage ?? schematicSass(config, workspace) ?? 'css',
        polyfills: strings(options['polyfills']).map((polyfill) => polyfillInput(polyfill, workspaceRoot))
    };
}

function styleLanguage(value: unknown): StyleLanguage | undefined {
    return typeof value === 'string' && STYLE_LANGUAGES.includes(value) ? (value as StyleLanguage) : undefined;
}

/** `scss` or `sass` when the component schematic of the project, else that of the workspace, writes stylesheets in it. */
function schematicSass(project: JsonObject, workspace: JsonObject): 'scss' | 'sass' | undefined {
    const style = [project, workspace]
        .map((owner) => objectOrEmpty(objectOrEmpty(owner['schematics'])[COMPONENT_SCHEMATIC])['style'])
        .find((value) => typeof value === 'string');

    return style === 'scss' || style === 'sass' ? style : undefined;
}

/**
 * A polyfill as the application builder of the Angular CLI resolves it: an entry that starts with `zone.js` or has no
 * extension is a package, one with an extension a file relative to the workspace when it is there, else a package too.
 */
function polyfillInput(polyfill: string, workspaceRoot: string): string {
    if (polyfill.startsWith('zone.js') || extname(polyfill) === '') return polyfill;

    const file = resolve(workspaceRoot, polyfill);

    return existsSync(file) ? file : polyfill;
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
