import { modifiedStamp, tsconfigFiles } from '../app/tsconfig-files.js';
import { type CompileResult, createPrototypeCompiler, type PrototypeCompiler, type PrototypeCompilerInput } from './prototype-compiler.js';

/**
 * A compiler of the prototypes that is created anew when what it read of the app's TypeScript setup at its creation
 * changes: the tsconfig of the build target or a config it extends, or one of the declaration files that tsconfig
 * lists. The compiler takes the options and those files once (see `createPrototypeCompiler`): with a listed `.d.ts`
 * deleted, every compile after would fail on the missing file (TS6053), and a new `paths` entry would not be seen.
 *
 * The check runs at the start of each compile and costs a `stat` per file. A new compiler starts without the program
 * of the one before, so its first compile takes as long as the first one of the server did. Compiles run one at a
 * time, in the order they were asked for, so that none runs on a compiler that was replaced meanwhile.
 *
 * `create` makes the compiler, `createPrototypeCompiler` unless a spec counts the calls.
 *
 * @throws PrototypeSetupError from `create` when the compiler cannot be created at the start. A compile after a change
 *         that leaves the tsconfig unreadable rejects with that error, and the next compile tries again.
 */
export function createRebuildingCompiler(
    input: PrototypeCompilerInput,
    create: (input: PrototypeCompilerInput) => PrototypeCompiler = createPrototypeCompiler
): PrototypeCompiler {
    const { ts } = input.toolchain;
    const watch = (): { files: string[]; stamp: string } => {
        const { configs, declarations } = tsconfigFiles(ts, input.project.tsConfig);
        const files = [...configs, ...declarations];

        return { files, stamp: modifiedStamp(files) };
    };
    let watched = watch();
    let compiler: PrototypeCompiler | undefined = create(input);
    let queue: Promise<unknown> = Promise.resolve();

    function current(): PrototypeCompiler {
        if (compiler === undefined || modifiedStamp(watched.files) !== watched.stamp) {
            compiler = undefined;
            watched = watch();
            compiler = create(input);
        }
        return compiler;
    }

    return {
        compile(request): Promise<CompileResult> {
            const result = queue.then(() => current().compile(request));

            queue = result.catch(() => undefined);
            return result;
        }
    };
}
