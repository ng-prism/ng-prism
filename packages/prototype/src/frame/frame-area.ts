import type { FrameNode } from '../shared/frame-structure.js';
import type { FrameStore } from './frame-store.js';
import { findArea, suggestArea } from './suggest-area.js';

/** The area of a frame that a prototype replaces, or why there is none, as the model is to read it. */
export type FrameArea = { ok: true; name: string; area: string; node: FrameNode } | { ok: false; error: string };

/**
 * The frame `name` of `store` and the area of it that a prototype replaces: the one chosen for it, else the suggested
 * one. When there is no such frame, or it cannot be read (a file of it deleted by hand), the error names the frames there
 * are, or says what went wrong.
 */
export function frameArea(store: FrameStore, name: string): FrameArea {
    try {
        const frame = store.read(name);

        if (frame === undefined) return { ok: false, error: unknownFrame(store, name) };

        const area = frame.area ?? suggestArea(frame.structure);
        const node = findArea(frame.structure, area);

        // The store saves only an area of the structure; a frame.json edited by hand may hold another.
        return node === undefined
            ? { ok: false, error: `The frame ${frame.name} has no area "${area}": choose one with select_frame_area.` }
            : { ok: true, name: frame.name, area, node };
    } catch (error) {
        return { ok: false, error: `The frame ${name} could not be read: ${error instanceof Error ? error.message : String(error)}` };
    }
}

/** `app-candidate-page (1040×1000)`: what the model may know of a node, its tag and size. */
export function describeNode({ tag, size }: FrameNode): string {
    return `${tag} (${size.width}×${size.height})`;
}

/** Why there is no frame `name`, with the names of those there are. */
export function unknownFrame(store: FrameStore, name: string): string {
    const names = store.list().map((frame) => `"${frame.name}"`);

    return names.length === 0
        ? `There is no frame named "${name}", and no frame yet: call open_frame_browser, and the designer takes one.`
        : `There is no frame named "${name}". The frames: ${names.join(', ')}.`;
}
