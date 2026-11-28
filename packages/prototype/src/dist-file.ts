/**
 * A file of the package's `dist/` folder that the build writes beside the compiled code: the bundled view
 * (`view/view.js`), the script of its stage (`view/stage-runner.js`) and the worker of the app scan
 * (`app-scan-worker.js`).
 *
 * This module has to stay at the top level of `src/`: from here, `../dist/` is the package's `dist/` whether this code
 * runs from `src/` (the specs), from `dist/dist-file.js`, or bundled into `dist/bin.js`.
 */
export function distFile(path: string): URL {
    return new URL(`../dist/${path}`, import.meta.url);
}
