import { readFileSync } from 'fs';
import { basename, dirname, join, posix } from 'path';
import { pathToFileURL } from 'url';
import type { CatalogToken } from '../../catalog/index.js';
import { readCssCustomProperties } from './css-custom-properties.js';
import { scanScssVariables } from './scss-variables.js';
import { tokenKind } from './token-kind.js';

type Sass = Awaited<ReturnType<typeof loadSass>>;

/**
 * Selector of the one rule that the generated stylesheet ends with, in which every variable of the file is a custom
 * property. The file's own CSS comes before it, and is not read.
 */
const OUTPUT_RULE = 'ng-prism-tokens';
const OUTPUT_DECLARATION = /^\s*--(\S+): (.*);$/;

export interface ReadTokensOptions {
    /** The library's built package folder, which the files are relative to. */
    packageDir: string;
    /** The name of the library's package: apps load an SCSS file with `@use '<libraryName>/<path>'`. */
    libraryName: string;
}

/**
 * Read the design tokens of the files `catalog.tokens` names, in the order given: the custom properties of a `.css`
 * file, and the top-level variables of a `.scss` file, whose values Sass resolves, so that `$large: $small * 2` is
 * `32px`. A file that cannot be used (it is neither of the two, cannot be read, or Sass cannot compile it) is left out
 * with a warning, and the others are still read. Sass is loaded only when a `.scss` file is read, and its absence stops
 * the run, since the catalog would otherwise silently miss the tokens that were asked for.
 *
 * @param files Paths inside the package, already checked with `checkPackageFiles`.
 */
export async function readTokens(files: readonly string[], { packageDir, libraryName }: ReadTokensOptions): Promise<{ tokens: CatalogToken[]; warnings: string[] }> {
    const tokens: CatalogToken[] = [];
    const warnings: string[] = [];
    let sass: Sass | undefined;

    for (const file of files) {
        const extension = posix.extname(file).toLowerCase();

        if (extension !== '.css' && extension !== '.scss') {
            warnings.push(`catalog.tokens: ${file} is neither a .css nor a .scss file, so its tokens are left out.`);
            continue;
        }

        let source: string;

        try {
            source = readFileSync(join(packageDir, file), 'utf-8');
        } catch (error) {
            warnings.push(`catalog.tokens: ${file} cannot be read, so its tokens are left out: ${reason(error)}`);
            continue;
        }

        if (extension === '.css') {
            tokens.push(...cssTokens(file, source));
            continue;
        }

        sass ??= await loadSass();

        try {
            tokens.push(...scssTokens(sass, { file, source, packageDir, libraryName }));
        } catch (error) {
            warnings.push(`catalog.tokens: Sass cannot compile ${file}, so its variables are left out: ${reason(error)}`);
        }
    }
    return { tokens, warnings };
}

/** `sass` is an optional peer of the core, which only `catalog.tokens` with an SCSS file needs. */
async function loadSass() {
    try {
        return await import('sass');
    } catch (error) {
        const { code, message } = error as { code?: string; message?: string };

        if ((code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND') && message?.includes("'sass'")) {
            throw new Error('ng-prism: catalog.tokens needs sass: install it with npm i -D sass', { cause: error });
        }
        throw error;
    }
}

function cssTokens(file: string, source: string): CatalogToken[] {
    return readCssCustomProperties(source).map(({ name, value, selector, description }) => ({
        name,
        value,
        kind: tokenKind(name, value),
        usage: `var(${name})`,
        selector,
        ...(description !== undefined && { description }),
        file
    }));
}

function scssTokens(sass: Sass, { file, source, packageDir, libraryName }: { file: string; source: string } & ReadTokensOptions): CatalogToken[] {
    // A variable that is assigned twice is one token: the last assignment has the value, and the comment above it counts.
    const variables = new Map(scanScssVariables(source).map((variable) => [variable.name, variable]));

    if (variables.size === 0) return [];

    const values = resolveVariables(sass, join(packageDir, file), packageDir);
    const namespace = basename(file)
        .replace(/\.scss$/i, '')
        .replace(/^_/, '');
    const modulePath = posix.join(posix.dirname(file), namespace);
    const tokens: CatalogToken[] = [];

    for (const { name, description } of variables.values()) {
        // Sass does not tell `$my_gap` from `$my-gap`.
        const value = values.get(name.replaceAll('_', '-'));

        // A variable that is null has no value to point to.
        if (value === undefined || value === 'null') continue;

        tokens.push({
            name: `$${name}`,
            value,
            kind: tokenKind(`$${name}`, value),
            usage: `${namespace}.$${name}`,
            use: `@use '${libraryName}/${modulePath}';`,
            ...(description !== undefined && { description }),
            file
        });
    }
    return tokens;
}

/**
 * What Sass makes of the variables of a file: a stylesheet that loads it and prints each variable of the module as a
 * custom property, with `meta.inspect` for its value, which is then read back. Keyed by the name Sass gives the
 * variable, which has hyphens where the file may have underscores.
 */
function resolveVariables(sass: Sass, absoluteFile: string, packageDir: string): Map<string, string> {
    const stylesheet = [
        "@use 'sass:meta';",
        `@use ${JSON.stringify(`./${basename(absoluteFile)}`)} as tokens;`,
        `${OUTPUT_RULE} {`,
        '    @each $name, $value in meta.module-variables(tokens) {',
        '        --#{$name}: #{meta.inspect($value)};',
        '    }',
        '}'
    ].join('\n');
    // The URL places the generated stylesheet next to the file, so that the file's own relative `@use` finds its neighbours.
    const { css } = sass.compileString(stylesheet, {
        url: pathToFileURL(join(dirname(absoluteFile), '_ng-prism-tokens.scss')),
        loadPaths: [packageDir],
        logger: sass.Logger.silent
    });
    const values = new Map<string, string>();

    // One declaration per line, as Sass prints them; the rule is the last one in the output.
    for (const line of css.slice(css.lastIndexOf(`${OUTPUT_RULE} {`)).split('\n')) {
        const declaration = OUTPUT_DECLARATION.exec(line);

        if (declaration !== null) values.set(declaration[1], declaration[2]);
    }
    return values;
}

function reason(error: unknown): string {
    const { sassMessage } = error as { sassMessage?: unknown };

    if (typeof sassMessage === 'string') return sassMessage;
    return error instanceof Error ? error.message : String(error);
}
