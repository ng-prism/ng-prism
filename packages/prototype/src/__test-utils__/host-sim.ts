import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { build } from 'esbuild';
import { chromium, type FrameLocator, type Page } from 'playwright';
import { createPrototypeServer } from '../server.js';
import { VIEW_URI } from '../view-html.js';

/**
 * The CSP that the MCP Apps spec gives a view that declares no domains, as the spike's host simulation used it: inline
 * scripts and styles, no `eval`, no network, `data:` for images only. `frame-src 'none'` is what ext-apps hosts add for
 * a view without `frameDomains`; the stage, an `<iframe srcdoc>`, loads under it all the same.
 */
export const SPEC_CSP =
    "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:; connect-src 'none'; frame-src 'none'";

type CallToolResult = Awaited<ReturnType<Client['callTool']>>;

/** How the host shows a view. */
export interface ShowOptions {
    /** The host context the bridge hands the view (theme, style variables, display modes). Default: light, inline only. */
    hostContext?: McpUiHostContext;
    /** The `prefers-color-scheme` of the page. Default `light`. */
    colorScheme?: 'light' | 'dark';
    /** The width of the view's iframe in px, as the chat gives it. Default 720. */
    width?: number;
    /** The arguments of the tool call, which the host sends the view before the result. */
    input?: Record<string, unknown>;
    /** Whether the host refuses a request for another display mode, as a host may. Default `false`. */
    refuseDisplayMode?: boolean;
}

/** A view the host shows, in a page of its own. */
export interface ShownView {
    page: Page;
    /** The view's iframe. */
    view: FrameLocator;
    /** The stage in the view: the iframe the prototype runs in. */
    stage: FrameLocator;
    /** The result of the tool call that the view shows. */
    result: CallToolResult;
    /** The console errors and uncaught exceptions of every frame, without Chromium's messages about CSP violations (see `violations`). */
    errors: string[];
    /** The sizes the view reported to the host, in order. */
    sizes: { width?: number; height?: number }[];
    /** The display modes the view asked the host for, in order. */
    displayModes: string[];
    /** The texts the view gave the model as context (`ui/update-model-context`), in order. */
    modelContexts: string[];
    /** The CSP violations of every frame (host, view, stage) so far, as `<directive> <blocked URI or "inline"> (<document> <line>:<column>)`. */
    violations(): Promise<string[]>;
}

/** Claude Desktop, played by Chromium: the prototype server, a client of it, and pages that show its view. */
export interface HostSim {
    /** The client the host talks to the server with. */
    client: Client;
    /** Calls `render_prototype` and shows its result in a new view. */
    render(args: { title?: string; source: string; frame?: string }, options?: ShowOptions): Promise<ShownView>;
    /** Shows a result of `render_prototype` in a new view, as the host hands it over. */
    show(result: CallToolResult, options?: ShowOptions): Promise<ShownView>;
    close(): Promise<void>;
}

/** What the host page runs: ext-apps' AppBridge, which plays the host's side of the protocol with the view. */
const HOST_SCRIPT = `
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

window.__showView = async ({ html, input, result, hostContext, width, refuseDisplayMode }) => {
    const frame = document.createElement('iframe');

    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.cssText = 'display: block; border: 1px solid rgb(128 128 128 / 40%); border-radius: 10px; height: 160px; width: ' + width + 'px';
    document.body.append(frame);

    const bridge = new AppBridge(null, { name: 'host-sim', version: '1.0.0' }, { serverTools: {}, openLinks: {}, updateModelContext: { text: {} } }, { hostContext });

    bridge.oncalltool = (params) => window.__callTool(params);
    bridge.onsizechange = ({ width, height }) => {
        window.__sizes.push({ width, height });
        if (height !== undefined) frame.style.height = height + 'px';
    };
    bridge.onupdatemodelcontext = async ({ content }) => {
        window.__modelContexts.push((content ?? []).map((block) => (block.type === 'text' ? block.text : '[' + block.type + ']')).join('\\n'));
        return {};
    };
    bridge.onrequestdisplaymode = async ({ mode }) => {
        window.__displayModes.push(mode);
        if (refuseDisplayMode) throw new Error('Not in this chat.');
        await bridge.sendHostContextChange({ displayMode: mode });
        return { mode };
    };
    bridge.oninitialized = async () => {
        await bridge.sendToolInput({ arguments: input });
        await bridge.sendToolResult(result);
    };
    // Listening before the view's document exists: its first message, ui/initialize, comes while it loads.
    await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
    frame.srcdoc = html;
};
`;

/**
 * Starts the prototype server of the app in `root` with an in-memory client, reads its view, and launches Chromium.
 * Each shown view gets a page of its own, as a chat shows each tool call in a view of its own: the view's iframe with
 * `sandbox="allow-scripts"` (no `allow-same-origin`, no `allow-forms`) and {@link SPEC_CSP}, connected to the host page
 * by ext-apps' `AppBridge` and `PostMessageTransport`. The view's tool calls go to the client.
 *
 * With `specCsp: false`, the view gets no CSP from the host, as Claude Desktop gives none that restricts it: only the
 * view's and the stage's own policies hold.
 */
export async function openHostSim(root: string, { specCsp = true }: { specCsp?: boolean } = {}): Promise<HostSim> {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await (await createPrototypeServer({ root, version: '0.0.0-test' })).connect(serverTransport);

    // A host of MCP Apps says so when it connects: the server gives a frame's page only to such a client (get_frame).
    const client = new Client({ name: 'host-sim', version: '1.0.0' }, { capabilities: { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } } });

    await client.connect(clientTransport);

    const [resource, hostScript, browser] = await Promise.all([client.readResource({ uri: VIEW_URI }), bundleHostScript(), chromium.launch()]);
    const content = resource.contents[0];
    const html = 'text' in content ? (specCsp ? withCsp(content.text) : content.text) : '';
    const pages: Page[] = [];

    async function show(result: CallToolResult, options: ShowOptions = {}): Promise<ShownView> {
        const width = options.width ?? 720;
        const page = await browser.newPage({ viewport: { width: width + 48, height: 900 } });
        const errors: string[] = [];
        const sizes: ShownView['sizes'] = [];
        const displayModes: string[] = [];
        const modelContexts: string[] = [];

        pages.push(page);
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
            // Chromium logs each CSP violation as an error too: violations() has them.
            if (message.type() === 'error' && !message.text().includes('Content Security Policy')) errors.push(message.text());
        });
        await page.emulateMedia({ colorScheme: options.colorScheme ?? 'light' });
        // In every frame, before its scripts: the stage is cross-origin to the host, so only a script of its own sees its violations.
        await page.addInitScript(() => {
            const found: string[] = [];

            Object.defineProperty(window, '__cspViolations', { value: found });
            document.addEventListener('securitypolicyviolation', (event) =>
                found.push(`${event.effectiveDirective} ${event.blockedURI || 'inline'} (${document.title || location.href} ${event.lineNumber}:${event.columnNumber})`)
            );
        });
        await page.exposeFunction('__callTool', (params: Parameters<Client['callTool']>[0]) => client.callTool(params));
        await page.exposeFunction('__reportSize', (size: { width?: number; height?: number }) => sizes.push(size));
        await page.exposeFunction('__reportDisplayMode', (mode: string) => displayModes.push(mode));
        await page.exposeFunction('__reportModelContext', (text: string) => modelContexts.push(text));
        await page.setContent(hostPage(hostScript, options.colorScheme ?? 'light'));

        // As `unknown`: Playwright's type of an argument would unfold the whole type of a tool result.
        const request: unknown = {
            html,
            input: options.input ?? {},
            result,
            hostContext: { theme: 'light', displayMode: 'inline', availableDisplayModes: ['inline'], ...options.hostContext } satisfies McpUiHostContext,
            width,
            refuseDisplayMode: options.refuseDisplayMode === true
        };

        await page.evaluate((shown) => (window as unknown as { __showView(options: unknown): Promise<void> }).__showView(shown), request);

        const view = page.frameLocator('iframe');

        return {
            page,
            view,
            stage: view.frameLocator('iframe'),
            result,
            errors,
            sizes,
            displayModes,
            modelContexts,
            violations: async () => {
                const found = await Promise.all(
                    page.frames().map((frame) => frame.evaluate(() => [...((window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [])]).catch(() => []))
                );

                return found.flat();
            }
        };
    }

    return {
        client,
        show,
        async render(args, options = {}) {
            const result = await client.callTool({ name: 'render_prototype', arguments: args });

            return show(result, { input: args, ...options });
        },
        async close() {
            await Promise.all(pages.map((page) => page.close().catch(() => undefined)));
            await browser.close();
            await client.close();
        }
    };
}

/** The view's page with {@link SPEC_CSP} as its first element, where a host that serves it from a sandbox proxy sets it as a header. */
function withCsp(html: string): string {
    return html.replace('<head>', `<head>\n<meta http-equiv="Content-Security-Policy" content="${SPEC_CSP}">`);
}

/** The host page: a chat-like background and the bridge, which reports sizes, display modes and model contexts to the spec through exposed functions. */
function hostPage(script: string, scheme: 'light' | 'dark'): string {
    const background = scheme === 'dark' ? '#262624' : '#f5f4ef';

    return [
        '<!doctype html>',
        '<html><head><meta charset="utf-8">',
        `<style>body { margin: 0; padding: 24px; background: ${background}; }</style>`,
        '</head><body>',
        '<script>window.__sizes = { push: (size) => window.__reportSize(size) }; window.__displayModes = { push: (mode) => window.__reportDisplayMode(mode) }; window.__modelContexts = { push: (text) => window.__reportModelContext(text) };</script>',
        `<script>${script.replace(/<\/(script)/gi, '<\\/$1')}</script>`,
        '</body></html>'
    ].join('\n');
}

/** {@link HOST_SCRIPT}, bundled for the browser with ext-apps from the repository. */
async function bundleHostScript(): Promise<string> {
    const result = await build({
        stdin: { contents: HOST_SCRIPT, resolveDir: join(__dirname, '..'), loader: 'js' },
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'es2022',
        write: false,
        logLevel: 'error'
    });

    return result.outputFiles[0].text;
}
