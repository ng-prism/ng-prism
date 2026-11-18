/**
 * What the server and the view of the chat hand each other: the structured content of a tool that shows something in
 * the view (`render_prototype`, `show_frame`), and the answers of the tools that only the view calls
 * (`get_prototype_bundle`, `get_frame`). The server and the view both import this file, so it imports nothing but the
 * other files of shared/, which import nothing.
 *
 * The model sees the structured content of `render_prototype` and `show_frame` too, so `PrototypeView` holds no code
 * and neither of them anything of a frame but its name and the ids of areas: the view asks for the bundle, which can be
 * megabytes, with `get_prototype_bundle`, and for the page of a frame, which shows real data, with `get_frame`; the
 * model sees neither.
 *
 * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
 */
import type { FrameStructure } from './frame-structure.js';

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
    /**
     * The frame the prototype is shown in (`render_prototype` with `frame`), and the area of it the prototype replaces:
     * the id of a node of its structure, the one chosen for the frame, else the one the server suggests. The view gets
     * the frame with `get_frame`.
     */
    frame?: { name: string; area: string };
}

/** The structured content of `show_frame`, which shows a frame to pick an area of. The view gets the frame with `get_frame`. */
export interface FrameView {
    mode: 'frame';
    name: string;
    /** The area the server suggests, the content of the route: the id of a node of the frame's structure. */
    suggested: string;
}

/**
 * The structured content of `get_frame`, which only the view calls: the page the designer took, at each width, with the
 * real data it shows (redacted by the config's rules only). The model never sees it.
 */
export interface FrameContent {
    name: string;
    /** The address the page was taken at, without query and hash, an id in the path as `:id`; a slug or other id may be left. */
    url: string;
    /**
     * The page at each width of the view, widest first. `html` is one element, `div.ngp-frame`, whose elements carry
     * their id in `data-ngp-id` (one that only a narrower width adds has none); `css` is scoped under `.ngp-frame`. No
     * scripts; images and fonts are inline.
     */
    widths: { width: number; html: string; css: string }[];
    /** The nodes an area can be: the parent of an area and its children are the areas next to it in size. */
    structure: FrameStructure;
    /** The area a prototype replaces: the one chosen for the frame, else `suggested`. */
    area: string;
    /** The area the server suggests, the content of the route. */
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
