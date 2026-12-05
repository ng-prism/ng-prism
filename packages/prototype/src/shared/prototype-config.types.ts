/**
 * The optional configuration of an app for `@ng-prism/prototype`, the default export of `ng-prism.prototype.ts` in the
 * app's root:
 *
 * ```ts
 * import type { PrototypeConfig } from '@ng-prism/prototype';
 *
 * export default {
 *     providers: [provideRouter([]), provideAnimations()],
 *     styles: ['src/styles.scss'],
 *     frame: { url: 'https://staging.example.com', redact: [{ pattern: 'Max \\w+', replacement: 'Name' }] },
 *     scan: { exclude: ['src/app/legacy/**'] }
 * } satisfies PrototypeConfig;
 * ```
 *
 * The server reads `styles`, `frame` and `scan` without running the file, so they have to be written as literal values.
 * `providers` is compiled together with the prototype and may be any code.
 *
 * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
 */
export interface PrototypeConfig {
    /**
     * The global setup of the app for every prototype, such as the router, translations or interceptors with fake data:
     * `Provider` or `EnvironmentProviders` of the app's Angular. Real code that is compiled with the prototype.
     */
    providers?: unknown[];
    /** Global stylesheets, relative to the app root. Default: the `styles` of the app's build target. */
    styles?: string[];
    /** The page of the running app that the designer can take as a frame for a prototype. */
    frame?: {
        /** The page to open: the staging system, for instance. */
        url?: string;
        /** What is replaced in the frame before the designer sees it, and before anything of it can reach the model. */
        redact?: RedactRule[];
    };
    /** What the scan of the app's own components leaves out. */
    scan?: {
        /** Globs relative to the app root, such as `src/app/legacy/**`. */
        exclude?: string[];
    };
}

/**
 * A replacement in the text of a frame. `pattern` is the source of a regular expression, with `flags` as in
 * `new RegExp(pattern, flags)`; `selector` is a CSS selector, whose elements get the replacement as their text.
 */
export type RedactRule = { pattern: string; flags?: string; replacement: string } | { selector: string; replacement: string };

/** What the server knows of `ng-prism.prototype.ts` after reading it statically: everything but the providers' code. */
export interface PrototypeConfigStatic {
    /** The absolute path of the file; not set when the app has none. */
    file?: string;
    /** Whether the file sets `providers`: the code itself is compiled with a prototype, not read here. */
    hasProviders: boolean;
    /** Not set when the file leaves them out, which means: the styles of the build target. */
    styles?: string[];
    frame: { url?: string; redact: RedactRule[] };
    scan: { exclude: string[] };
}
