import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { ParseConfigFileHost } from 'typescript';

type TypeScript = typeof import('typescript');

/** The files that the compiler and the app scan read of the app's tsconfig. */
export interface TsconfigFiles {
    /** The tsconfig and every file TypeScript read to follow its `extends`, absolute, in the order read. */
    configs: string[];
    /** The declaration files among the files the tsconfig lists (`files` and `include`), absolute. */
    declarations: string[];
}

/**
 * The files of the tsconfig `tsConfig` that a compile depends on beyond the sources it imports: the chain of configs it
 * extends, and the declaration files it lists, such as the global types in `src/typings.d.ts` that no file imports.
 * What cannot be read is left out: a tsconfig that does not parse gives itself and nothing else.
 */
export function tsconfigFiles(ts: TypeScript, tsConfig: string): TsconfigFiles {
    const configs = new Set<string>([resolve(tsConfig)]);
    const host: ParseConfigFileHost = {
        useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
        getCurrentDirectory: () => dirname(tsConfig),
        fileExists: (path) => ts.sys.fileExists(path),
        readDirectory: (...args) => ts.sys.readDirectory(...args),
        readFile: (path) => {
            const text = ts.sys.readFile(path);

            if (text !== undefined) configs.add(resolve(path));
            return text;
        },
        onUnRecoverableConfigFileDiagnostic: () => undefined
    };
    const parsed = ts.getParsedCommandLineOfConfigFile(tsConfig, {}, host);

    return { configs: [...configs], declarations: (parsed?.fileNames ?? []).filter((name) => /\.d\.[cm]?ts$/.test(name)).map((name) => resolve(name)) };
}

/** When each of `files` was last changed, as one string: it changes when one of them changes, appears or is gone. */
export function modifiedStamp(files: readonly string[]): string {
    return files.map((file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 'none').join('|');
}
