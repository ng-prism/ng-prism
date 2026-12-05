import type { Hint, PrototypeView } from '../shared/view-protocol.js';

export type PanelName = 'hints' | 'code';

/** The id of each panel, by which the button that opens it names it (`aria-controls`). */
export const PANEL_IDS: Record<PanelName, string> = { hints: 'prism-panel-hints', code: 'prism-panel-code' };

/** The hints and the code of the prototype, which open below the stage. */
export interface Panels {
    readonly element: HTMLElement;
    show(view: Pick<PrototypeView, 'hints' | 'mocks' | 'source'>): void;
    /** Opens or closes a panel; returns whether it is open now. */
    toggle(name: PanelName): boolean;
}

/** What the hints say before the message, by their kind. */
const KIND_LABELS: Record<Hint['kind'], string> = { token: 'Token', template: 'Template', compiler: 'Compiler' };

export function createPanels(): Panels {
    const element = document.createElement('div');
    const hints = panel('Hints', PANEL_IDS.hints);
    const code = panel('Code', PANEL_IDS.code);
    const list = document.createElement('ul');
    const bar = document.createElement('div');
    const copy = document.createElement('button');
    const status = document.createElement('span');
    const pre = document.createElement('pre');
    const source = document.createElement('code');
    const panels: Record<PanelName, HTMLElement> = { hints, code };

    element.className = 'panels';
    list.className = 'hints';
    bar.className = 'panel__bar';
    copy.type = 'button';
    copy.className = 'chip';
    copy.textContent = 'Copy';
    status.className = 'panel__status';
    status.setAttribute('role', 'status');
    pre.className = 'code';
    pre.tabIndex = 0;
    pre.append(source);
    bar.append(copy, status);
    hints.append(list);
    code.append(bar, pre);
    element.append(hints, code);

    copy.addEventListener('click', () => {
        void copyCode();
    });

    /** Writes the code to the clipboard, or where the host does not allow that, selects it for the designer to copy. */
    async function copyCode(): Promise<void> {
        try {
            if (navigator.clipboard === undefined) throw new Error('No clipboard in this view.');
            await navigator.clipboard.writeText(source.textContent ?? '');
            status.textContent = 'Copied';
        } catch {
            const selection = document.getSelection();
            const range = document.createRange();

            range.selectNodeContents(source);
            selection?.removeAllRanges();
            selection?.addRange(range);
            pre.focus();
            status.textContent = 'Press ⌘C / Ctrl+C';
        }
    }

    return {
        element,
        show({ hints: found, mocks, source: text }) {
            list.replaceChildren(
                ...found.map(hintItem),
                ...mocks.map((mock) =>
                    item('mock', 'Mock', [codeElement(mock), ' is rebuilt in the prototype and marked in the stage: the app keeps the real one to itself.'])
                )
            );
            if (found.length === 0 && mocks.length === 0)
                list.replaceChildren(item('none', '', ['No hints: the prototype uses the tokens and the components as they are.']));
            source.textContent = text;
            status.textContent = '';
        },
        toggle(name) {
            const target = panels[name];

            target.hidden = !target.hidden;
            return !target.hidden;
        }
    };
}

function panel(label: string, id: string): HTMLElement {
    const section = document.createElement('section');

    section.id = id;
    section.className = 'panel';
    section.setAttribute('aria-label', label);
    section.hidden = true;
    return section;
}

function hintItem({ kind, message, line }: Hint): HTMLLIElement {
    return item(kind, line === undefined ? KIND_LABELS[kind] : `${KIND_LABELS[kind]} · line ${line}`, inlineCode(message));
}

function item(kind: string, label: string, content: (Node | string)[]): HTMLLIElement {
    const li = document.createElement('li');

    li.className = `hint hint--${kind}`;
    if (label !== '') {
        const tag = document.createElement('span');

        tag.className = 'hint__label';
        tag.textContent = label;
        li.append(tag, ' ');
    }
    li.append(...content);
    return li;
}

/** The message with what it puts in backticks as code, the way the server writes values and token names. */
function inlineCode(message: string): (Node | string)[] {
    return message.split('`').map((part, index) => (index % 2 === 1 ? codeElement(part) : part));
}

function codeElement(text: string): HTMLElement {
    const element = document.createElement('code');

    element.textContent = text;
    return element;
}
