/**
 * What the server and the view of the chat hand each other: the structured content of a tool that shows something in
 * the view (`render_prototype`), and the answers of the tools that only the view calls (`get_prototype_bundle`). The
 * server and the view both import this file, so it imports nothing.
 *
 * The model sees the structured content of `render_prototype` too, so `PrototypeView` holds no code: the view asks for
 * the bundle, which can be megabytes, with `get_prototype_bundle`, which the model does not see.
 *
 * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
 */

/** What the server tells next to a compiled prototype, beyond the compiler's errors. */
export interface Hint {
    /** `token`: a hard value equals a design token. `template`: a finding of the template check. `compiler`: a warning of the compiler. */
    kind: 'token' | 'template' | 'compiler';
    message: string;
    /** The line in the prototype's file, from 1; for a token the one where the styles begin. Not set when it is not known. */
    line?: number;
}

/** The structured content of `render_prototype`: a prototype that compiled, and what the server found in it. */
export interface PrototypeView {
    mode: 'prototype';
    /** Names the prototype within one run of the server: `p1`, `p2`, … The view hands it to `get_prototype_bundle`. */
    id: string;
    /**
     * The run of the server the prototype is from. Ids start at `p1` in every run, so `get_prototype_bundle` requires
     * it with the id: a view of an earlier run, shown again after a restart, gets an error, not another prototype.
     */
    session: string;
    title: string;
    /** Counts the prototypes of the same `title` in this run of the server, from 1. */
    version: number;
    /** The TypeScript file of the prototype, as the model wrote it. */
    source: string;
    hints: Hint[];
    /** The classes the template rebuilds as mocks (`data-prism-mock="<Class>"`), each once, in the order they appear. */
    mocks: string[];
    /** The version of the app layer that the bundle takes the app's code from (see `PrototypeBundle.layer`). */
    layer: string;
    /** The frame the prototype is shown in, and the area of it the prototype replaces. */
    frame?: { name: string; area: string };
}

/** The structured content of a tool that shows a frame to pick an area of. */
export interface FrameView {
    mode: 'frame';
    name: string;
    /** The area the server suggests. */
    suggested: string;
}

/**
 * The structured content of `get_prototype_bundle`. The view runs, each as a classic script, the runtime (from the
 * page, `#prism-runtime`), then `layer.js` (once per `layer.version`), then `js`, and mounts what `js` sets as
 * `window.__prismPrototype` with `window.__prism.mount`.
 */
export interface PrototypeBundle {
    id: string;
    /** The prototype's bundle: a classic script that sets `window.__prismPrototype = { prototype, config? }`. */
    js: string;
    /**
     * The app layer the bundle takes the app's code from: a classic script that sets `window.__prism.app`. The empty
     * layer for a prototype that reaches little of the app, whose bundle holds that code itself.
     */
    layer: { version: string; js: string };
}
