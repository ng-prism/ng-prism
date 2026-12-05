import * as vm from 'node:vm';

/**
 * Fails with a message that says what to do when the specs cannot load ES modules from `node_modules`.
 *
 * The toolchain of an app (`@angular/compiler-cli`, its linker and Babel 8) is ES modules, which Jest's CommonJS module
 * system cannot `require`. The package's specs therefore keep `import()` as it is (`ignoreDynamic` in `.spec.swcrc`),
 * and Jest loads what it imports as native ES modules, which needs Node's `vm.SourceTextModule`: the flag
 * `--experimental-vm-modules`, which `project.json` › `test` sets in `NODE_OPTIONS`.
 */
export function assertNativeImport(): void {
    if (!('SourceTextModule' in vm)) {
        throw new Error(
            'This spec loads the Angular compiler, an ES module, which needs NODE_OPTIONS=--experimental-vm-modules. ' +
                'Run it with `npx nx test prototype`, which sets it (packages/prototype/project.json › test › options.env).'
        );
    }
}
