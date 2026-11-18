import { STAGE_WIDTHS } from '../shared/stage-widths.js';
import { PANEL_IDS, type PanelName } from './panels.js';
import type { StageWidth } from './stage.js';

/** A step of the picking of a frame's area: the parent area, the largest child, or saving the area chosen. */
export type AreaStep = 'larger' | 'smaller' | 'fits';

/** What the buttons of the toolbar ask for. */
export interface ToolbarActions {
    width(width: StageWidth): void;
    panel(name: PanelName): void;
    frame(): void;
    area(step: AreaStep): void;
    fullscreen(): void;
}

/** What the buttons that pick the area of a frame can do now. */
export interface PickerState {
    /** The area has a parent in the structure. */
    larger: boolean;
    /** The area has children in the structure. */
    smaller: boolean;
    /** The area chosen is the one saved for the frame from this view. */
    saved: boolean;
}

/** The bar above the stage: what is shown, the widths, and the switches for the frame, the panels and fullscreen. */
export interface Toolbar {
    readonly element: HTMLElement;
    showTitle(title: string, version?: number): void;
    showWidth(width: StageWidth): void;
    /** The number of entries of the Hints panel (hints and mocks) on its button; `undefined` hides the button (no prototype yet). */
    showHints(count: number | undefined): void;
    showPanel(name: PanelName, open: boolean): void;
    /**
     * The Frame switch shows only for a prototype in a frame (`undefined` hides it), pressed while the frame shows around
     * the prototype. With `unavailable`, it is off and disabled, and says why in its title and in the status line, which
     * it clears again once the switch is available.
     */
    showFrame(state: { on: boolean; unavailable?: string } | undefined): void;
    /** Larger, Smaller and Fits show only for a frame to pick an area of (`show_frame`); `undefined` hides them. */
    showPicker(state: PickerState | undefined): void;
    /** What the toolbar says: that the area is saved, or why it is not, or that a frame could not be loaded; empty says nothing. */
    showStatus(text: string, kind?: 'done' | 'error'): void;
    /** The Fullscreen button shows only when the host offers that display mode. */
    showFullscreen(available: boolean, active: boolean): void;
}

export function createToolbar(actions: ToolbarActions): Toolbar {
    const element = document.createElement('div');
    const brand = document.createElement('span');
    const title = document.createElement('span');
    const widths = document.createElement('div');
    const frame = chip('Frame', () => actions.frame());
    const picker = document.createElement('div');
    const larger = chip('Larger', () => actions.area('larger'));
    const smaller = chip('Smaller', () => actions.area('smaller'));
    const fits = chip('Fits', () => actions.area('fits'));
    const status = document.createElement('span');
    const hints = chip('Hints', () => actions.panel('hints'));
    const code = chip('Code', () => actions.panel('code'));
    const fullscreen = chip('Fullscreen', () => actions.fullscreen());
    const widthButtons = new Map<StageWidth, HTMLButtonElement>();
    const panelButtons: Record<PanelName, HTMLButtonElement> = { hints, code };

    element.className = 'toolbar';
    element.setAttribute('role', 'toolbar');
    element.setAttribute('aria-label', 'Prototype');
    brand.className = 'toolbar__brand';
    brand.textContent = 'ng-prism';
    title.className = 'toolbar__title';
    widths.className = 'toolbar__widths';
    widths.setAttribute('role', 'group');
    widths.setAttribute('aria-label', 'Width');
    for (const name of Object.keys(STAGE_WIDTHS) as StageWidth[]) {
        const button = document.createElement('button');

        button.type = 'button';
        button.textContent = name;
        button.title = `${STAGE_WIDTHS[name]} px`;
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => actions.width(name));
        widthButtons.set(name, button);
        widths.append(button);
    }
    frame.setAttribute('aria-pressed', 'false');
    frame.hidden = true;
    picker.className = 'toolbar__picker';
    picker.setAttribute('role', 'group');
    picker.setAttribute('aria-label', 'Area');
    picker.hidden = true;
    larger.title = 'The area around this one';
    smaller.title = 'The largest area in this one';
    fits.title = 'Show prototypes of this frame in this area';
    fits.setAttribute('aria-pressed', 'false');
    picker.append(larger, smaller, fits);
    status.className = 'toolbar__status';
    status.setAttribute('role', 'status');
    hints.setAttribute('aria-expanded', 'false');
    hints.setAttribute('aria-controls', PANEL_IDS.hints);
    hints.hidden = true;
    code.setAttribute('aria-expanded', 'false');
    code.setAttribute('aria-controls', PANEL_IDS.code);
    code.hidden = true;
    fullscreen.hidden = true;
    element.append(brand, title, widths, frame, picker, status, hints, code, fullscreen);

    function showStatus(text: string, kind: 'done' | 'error' = 'done'): void {
        // In the page while it says nothing, so that a screen reader announces what it says next.
        status.textContent = text;
        status.dataset['kind'] = kind;
    }

    return {
        element,
        showTitle(text, version) {
            title.textContent = version === undefined ? text : `${text} · v${version}`;
            title.title = title.textContent;
        },
        showWidth(name) {
            for (const [candidate, button] of widthButtons) button.setAttribute('aria-pressed', String(candidate === name));
        },
        showHints(count) {
            hints.hidden = count === undefined;
            code.hidden = count === undefined;
            hints.textContent = `Hints (${count ?? 0})`;
            hints.classList.toggle('chip--warn', (count ?? 0) > 0);
        },
        showPanel(name, open) {
            panelButtons[name].setAttribute('aria-expanded', String(open));
        },
        showFrame(state) {
            const said = frame.title;

            frame.hidden = state === undefined;
            frame.disabled = state?.unavailable !== undefined;
            frame.title = state?.unavailable ?? '';
            frame.setAttribute('aria-pressed', String(state?.on === true && state.unavailable === undefined));
            // A disabled button's title is read by few: the status line says it too, and only what it said itself is taken back.
            if (state?.unavailable !== undefined) {
                if (status.textContent !== state.unavailable) showStatus(state.unavailable);
            } else if (said !== '' && status.textContent === said) {
                showStatus('');
            }
        },
        showPicker(state) {
            picker.hidden = state === undefined;
            larger.disabled = state?.larger !== true;
            smaller.disabled = state?.smaller !== true;
            fits.setAttribute('aria-pressed', String(state?.saved === true));
        },
        showStatus,
        showFullscreen(available, active) {
            fullscreen.hidden = !available;
            fullscreen.textContent = active ? 'Exit fullscreen' : 'Fullscreen';
            fullscreen.setAttribute('aria-pressed', String(active));
        }
    };
}

function chip(label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = 'chip';
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
}
