import { STAGE_WIDTHS } from '../shared/stage-widths.js';
import type { PanelName } from './panels.js';
import type { StageWidth } from './stage.js';

/** What the buttons of the toolbar ask for. */
export interface ToolbarActions {
    width(width: StageWidth): void;
    panel(name: PanelName): void;
    frame(): void;
    fullscreen(): void;
}

/** The bar above the stage: what is shown, the widths, and the switches for the frame, the panels and fullscreen. */
export interface Toolbar {
    readonly element: HTMLElement;
    showTitle(title: string, version?: number): void;
    showWidth(width: StageWidth): void;
    /** The number of hints on the Hints button; `undefined` hides the button (no prototype yet). */
    showHints(count: number | undefined): void;
    showPanel(name: PanelName, open: boolean): void;
    /** The Frame switch shows only for a prototype in a frame (Task 16 fills it in). */
    showFrame(available: boolean, on?: boolean): void;
    /** The Fullscreen button shows only when the host offers that display mode. */
    showFullscreen(available: boolean, active: boolean): void;
}

export function createToolbar(actions: ToolbarActions): Toolbar {
    const element = document.createElement('div');
    const brand = document.createElement('span');
    const title = document.createElement('span');
    const widths = document.createElement('div');
    const frame = chip('Frame', () => actions.frame());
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
    hints.setAttribute('aria-expanded', 'false');
    hints.hidden = true;
    code.setAttribute('aria-expanded', 'false');
    code.hidden = true;
    fullscreen.hidden = true;
    element.append(brand, title, widths, frame, hints, code, fullscreen);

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
        showFrame(available, on = false) {
            frame.hidden = !available;
            frame.setAttribute('aria-pressed', String(on));
        },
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
