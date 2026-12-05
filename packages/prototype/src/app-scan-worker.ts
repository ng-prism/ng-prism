/**
 * The worker that scans the app's components for `appCatalogSource`, off the event loop of the server: the scan creates
 * a TypeScript program of the whole app and blocks while it does, for seconds on a large app. It gets an
 * `AppScanRequest` as `workerData` and posts one `AppScanReply`.
 *
 * The build bundles the core's `scanApp` into `dist/app-scan-worker.js` (scripts/bundle-dist.mjs), since an app has
 * no `@ng-prism/core` installed; it stays at the top level of `src/`, where `distFile` finds it.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { scanApp } from '@ng-prism/core/app-scan';
import picomatch from 'picomatch';
import type { AppScanReply, AppScanRequest } from './sources/app-source.js';

const { exclude, ...options } = workerData as AppScanRequest;
let reply: AppScanReply;

try {
    // `dot`: a glob such as `src/app/legacy/**` leaves out everything below the folder, dotted names too.
    const { catalog, warnings } = scanApp({ ...options, ...(exclude.length > 0 && { exclude: picomatch(exclude, { dot: true }) }) });

    reply = { ok: true, catalog, warnings };
} catch (error) {
    reply = { ok: false, message: error instanceof Error ? error.message : String(error) };
}

parentPort?.postMessage(reply);
