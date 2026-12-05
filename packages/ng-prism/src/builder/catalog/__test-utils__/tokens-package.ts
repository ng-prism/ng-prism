import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

/** A library's built package folder in a temp folder, with token files in it. */
export interface TokensPackage {
    /** The package folder: what `catalog.tokens` paths are relative to. */
    dir: string;
    /** Removes the folder. */
    cleanup(): void;
}

const FIXTURE = join(__dirname, '..', '__fixtures__', 'tokens-package');

/**
 * The SCSS of the fixture package, written here and not committed as files: the repository's settings keep `.scss` files
 * out of `packages/`, whose stylesheets are plain CSS. The plain CSS of the package, `styles/theme.css`, is in
 * `__fixtures__/tokens-package`. Paths are relative to the package folder.
 */
export const TOKENS_PACKAGE_SCSS: Readonly<Record<string, string>> = {
    'styles/_colours.scss': '$blue: #0055ff;\n',
    'styles/_tokens.scss': [
        "@use './colours' as *;",
        '',
        '// Brand blue',
        '$fx-color-brand: $blue;',
        '$fx-space-small: 16px;',
        '$fx-space-large: $fx-space-small * 2;',
        '$-private: 1px;',
        ''
    ].join('\n')
};

/**
 * Creates the fixture package in a new temp folder: `styles/theme.css` from `__fixtures__/tokens-package`, the SCSS of
 * {@link TOKENS_PACKAGE_SCSS}, and `files` on top, which replace a file of the same path.
 */
export function createTokensPackage(files: Readonly<Record<string, string>> = {}): TokensPackage {
    const dir = mkdtempSync(join(tmpdir(), 'ng-prism-tokens-'));

    cpSync(FIXTURE, dir, { recursive: true });
    for (const [path, content] of Object.entries({ ...TOKENS_PACKAGE_SCSS, ...files })) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), content, 'utf-8');
    }
    return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
