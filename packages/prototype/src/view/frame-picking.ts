import type { App } from '@modelcontextprotocol/ext-apps';
import type { FrameContent, FrameView } from '../shared/view-protocol.js';
import { createFrameAreas, type FrameAreas } from './frame-areas.js';
import type { Stage } from './stage.js';
import { messageOf, textOf } from './tool-text.js';
import type { AreaStep, Toolbar } from './toolbar.js';

/** A frame the designer picks an area of: its areas, the one chosen, and the one saved for it. */
interface Picked {
    name: string;
    areas: FrameAreas;
    area: string;
    saved?: string;
}

/** The picking of a frame's area in the view, for a result of `show_frame`. */
export interface FramePicking {
    /**
     * Shows a result of `show_frame`: the page of the frame (`get_frame`) with its area outlined, for the designer to
     * pick another. `current` says whether the result is still the one the view shows, once the page has come.
     */
    show(view: FrameView, current: () => boolean): Promise<void>;
    /** Chooses an area, by a click in the stage: an id of the structure, else nothing happens. */
    select(area: string): void;
    /** Larger, Smaller or Fits. */
    step(step: AreaStep): Promise<void>;
    /** Ends the picking: the view shows something else. */
    clear(): void;
}

/**
 * The picking of a frame's area: the area chosen and the structure it moves along (Larger, Smaller), the outline in the
 * stage, Larger, Smaller and Fits in the toolbar, and the saving of an area (`save_frame_area`). When the area is
 * saved, the model learns the frame's name, the area's tag and size, never the label the stage shows, which may be a
 * heading of the page.
 */
export function createFramePicking({ app, stage, toolbar }: { app: App; stage: Stage; toolbar: Toolbar }): FramePicking {
    let picked: Picked | undefined;

    function select(area: string): void {
        if (picked === undefined || picked.areas.node(area) === undefined) return;
        picked.area = area;
        stage.selectArea(area);
        toolbar.showStatus('');
        showButtons();
    }

    /** Larger, Smaller and Fits as the area chosen allows them. */
    function showButtons(): void {
        if (picked === undefined) return;

        const { areas, area, saved } = picked;

        toolbar.showPicker({ larger: areas.larger(area) !== undefined, smaller: areas.smaller(area) !== undefined, saved: saved === area });
    }

    async function save(current: Picked): Promise<void> {
        const { name, area, areas } = current;

        try {
            const answer = await app.callServerTool({ name: 'save_frame_area', arguments: { name, area } });

            if (answer.isError === true) {
                toolbar.showStatus(textOf(answer) ?? 'The area was not saved.', 'error');
                return;
            }
        } catch (error) {
            toolbar.showStatus(`The area was not saved: ${messageOf(error)}`, 'error');
            return;
        }
        current.saved = area;
        if (picked === current && current.area === area) {
            showButtons();
            toolbar.showStatus('Saved');
        }
        if (app.getHostCapabilities()?.updateModelContext === undefined) return;
        // The frame by the name the model knows from list_frames, never a text of the page.
        await app.updateModelContext({ content: [{ type: 'text', text: `Frame area of ${name} chosen: ${areas.describe(area)}` }] }).catch(() => undefined);
    }

    return {
        async show(view, current) {
            toolbar.showTitle(view.name);
            toolbar.showHints(undefined);
            toolbar.showFrame(undefined);
            stage.showMessage('Loading the frame …');

            const content = await fetchFrame(app, view.name);

            if (!current()) return;
            if (typeof content === 'string') {
                stage.showMessage(content, 'error');
                return;
            }

            const areas = createFrameAreas(content.structure);
            // The area of the frame, else the one suggested: an area is a node of the structure, which a frame.json edited by hand may not hold.
            const area = [content.area, view.suggested, content.suggested].find((id) => areas.node(id) !== undefined) ?? content.structure.root.id;

            // The area saved for the frame, unless it is the suggested one (which is shown the same whether saved or not).
            picked = { name: content.name, areas, area, ...(area === content.area && content.area !== content.suggested && { saved: area }) };
            showButtons();
            stage.run({ css: '', scripts: [], frame: { pages: content.widths, area, visible: true, pick: areas.ids } });
        },
        select,
        async step(step) {
            if (picked === undefined) return;
            if (step === 'fits') {
                await save(picked);
                return;
            }

            const next = step === 'larger' ? picked.areas.larger(picked.area) : picked.areas.smaller(picked.area);

            if (next !== undefined) select(next);
        },
        clear() {
            picked = undefined;
            toolbar.showPicker(undefined);
            toolbar.showStatus('');
        }
    };
}

/** The page of the frame `name` (`get_frame`), or a sentence that says why it could not be loaded. */
export async function fetchFrame(app: App, name: string): Promise<FrameContent | string> {
    let reason: string;

    try {
        const answer = await app.callServerTool({ name: 'get_frame', arguments: { name } });

        if (answer.isError !== true && isFrameContent(answer.structuredContent)) return answer.structuredContent;
        reason = textOf(answer) ?? 'the server sent no page of it.';
    } catch (error) {
        reason = messageOf(error);
    }
    return `The frame ${name} could not be loaded: ${reason}`;
}

function isFrameContent(value: unknown): value is FrameContent {
    const content = value as Partial<FrameContent> | undefined;

    return (
        typeof content?.name === 'string' &&
        typeof content.area === 'string' &&
        typeof content.suggested === 'string' &&
        typeof content.structure?.root?.id === 'string' &&
        Array.isArray(content.widths) &&
        content.widths.length > 0 &&
        content.widths.every((page) => typeof page?.width === 'number' && typeof page.html === 'string' && typeof page.css === 'string')
    );
}
