import { resolve } from 'node:path';
import { createServer, type DiscoveredCatalog, findCatalogs } from '@ng-prism/mcp';
import { type AngularProject, PrototypeSetupError, readAngularProject } from './app/angular-project.js';
import { prototypeInstructions } from './instructions.js';
import { prepare, type Prepared, preparing, setupFailure } from './prepare.js';
import { createSaidOnce } from './tools/compile-steps.js';
import { registerFrameTools } from './tools/frame-tools.js';
import { registerPreviewTool } from './tools/preview-prototype.js';
import { registerPrototypeTools } from './tools/render-prototype.js';
import { unavailableViewHtml, VIEW_MIME, VIEW_URI, viewHtml } from './view-html.js';

export { VIEW_MIME, VIEW_URI } from './view-html.js';

/** The server of `@ng-prism/mcp`, with the tools and the view of the prototypes registered on it. */
export type PrototypeServer = ReturnType<typeof createServer>;

export interface PrototypeServerOptions {
    /** The folder of the app's `angular.json`. */
    root: string;
    /** The application of angular.json to prototype in; the only one when not given. */
    project?: string;
    /** The version of @ng-prism/prototype, which the server reports and the caches are keyed on. */
    version: string;
}

/**
 * The MCP server of the prototypes, not yet attached to a transport: the catalog tools of `@ng-prism/mcp`, with the
 * app's own catalog as the source `app` beside the libraries, `render_prototype` and the view it shows its result in,
 * `preview_prototype`, which shows the model a picture of a prototype first (preview-prototype.ts), and the tools of the
 * frames, pages of the app that a prototype is shown in (frame-tools.ts).
 *
 * It returns before the app is prepared (see `prepare`), which takes seconds and on a large app longer than a client
 * waits for a server to start: the catalog tools answer at once, and the prototype and frame tools and the view wait
 * for the preparation. When it fails, they answer with what keeps it from working, and the catalog tools go on; the
 * next prototype tool call or read of the view prepares the app again (see `preparing`), so a fix in the app's files
 * needs no restart. The Chrome of the frames and the browser of the previews are closed with the server.
 *
 * @experimental Experimental until 23.0.0: the tools and their answers may change in a 22.x minor release.
 */
export async function createPrototypeServer({ root, project, version }: PrototypeServerOptions): Promise<PrototypeServer> {
    const appRoot = resolve(root);
    const preparation = preparing(() => prepare(appRoot, project, version));
    const appCatalogs = (): DiscoveredCatalog[] => {
        const catalog = preparation.appCatalog();

        return catalog === undefined ? [] : [{ catalog, source: 'app', dir: appRoot }];
    };
    const server = createServer({
        root: appRoot,
        version,
        name: 'ng-prism-prototype',
        extraCatalogs: appCatalogs,
        instructions: prototypeInstructions(angularProject(appRoot, project))
    });
    /** The page of the view, built once per attempt of the preparation: the runtime is the same for every prototype it prepares. */
    let page: { of: Promise<Prepared>; html: Promise<string> } | undefined;

    server.registerResource(
        'prototype-view',
        VIEW_URI,
        { title: 'Prototype', description: 'The live view of a prototype, built from the components of the app and its libraries.', mimeType: VIEW_MIME },
        async () => {
            // After a failed attempt, this starts the next one, as a prototype tool does.
            const ready = preparation.ready();

            if (page?.of !== ready) {
                page = {
                    of: ready,
                    html: ready.then(
                        ({ runtime }) => viewHtml(runtime),
                        (error: unknown) =>
                            unavailableViewHtml(`${setupFailure(error)}\n\nOnce this is fixed, ask for the prototype again: the server then prepares the app again.`)
                    )
                };
            }

            return { contents: [{ uri: VIEW_URI, mimeType: VIEW_MIME, text: await page.html, _meta: { ui: { prefersBorder: true } } }] };
        }
    );
    // The two tools share what they say once: a render after previews does not repeat what the model read in them.
    const tools = { ready: () => preparation.ready(), catalogs: () => [...appCatalogs(), ...findCatalogs(appRoot).catalogs], saidOnce: createSaidOnce() };

    registerPrototypeTools(server, tools);
    registerPreviewTool(server, tools);
    registerFrameTools(server, { ready: () => preparation.ready() });
    return server;
}

/** The app's Angular project, or `undefined` when the folder is no workspace the server can read. */
function angularProject(root: string, project: string | undefined): AngularProject | undefined {
    try {
        return readAngularProject(root, project);
    } catch (error) {
        if (error instanceof PrototypeSetupError) return undefined;
        throw error;
    }
}
