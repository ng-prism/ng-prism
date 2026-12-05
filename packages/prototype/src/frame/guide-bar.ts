/// <reference lib="dom" />

/** What the guide bar needs to know; plain data, as it goes into the page as JSON. */
export interface GuideBarInput {
    /** The id of the bar's element. */
    id: string;
    /** The function the server exposes to the page, which takes it (`exposeBinding`). */
    binding: string;
    /** The property of `window` through which the server hides the bar and shows a message in it. */
    control: string;
    /** What the bar says after "ng-prism". */
    text: string;
    button: string;
}

/** The guide bar of the frame browser, which explains what to do and takes the page. */
export const GUIDE_BAR: GuideBarInput = {
    id: 'ng-prism-guide',
    binding: '__ngPrismTakePage',
    control: '__ngPrismGuide',
    text: ' — Log in, go to the page and set it up the way you need it (menus open, filters set). Then:',
    button: 'Take this page'
};

/** What the server can do with the bar from outside: `window[GUIDE_BAR.control]`. */
export interface GuideControl {
    /** Takes the bar out of the page; `show` puts it back. */
    hide(): void;
    /** Puts the bar back, with `message` in place of the explanation. */
    show(message: string): void;
}

/**
 * The guide bar, as the frame browser's init script (`addInitScript`): a narrow bar at the top of the window that says
 * what to do, with the button "Take this page", which calls the server's binding.
 *
 * It must neither be lifted nor disturb the page it sits on:
 * - It is an element of its own below `<html>`, outside `body`, which the lift clones, with its content in a closed
 *   shadow root, above everything (the highest z-index).
 * - Its events do not reach the page: a listener on `window` in the capture phase, registered before any script of the
 *   page, stops each pointer, mouse, touch, key and focus event aimed at the bar, before a listener of the page sees it,
 *   and keeps a press from moving the focus. A click on a menu's "outside" would otherwise close the menu that the
 *   designer opened to take it. The same listener then acts on the click itself.
 * - Its styles come through the shadow root's adopted stylesheet and the element's CSSOM, which a page's Content
 *   Security Policy lets through, and it builds its content without `innerHTML` (Trusted Types).
 *
 * Runs in the top frame only. It uses nothing outside itself and only syntax that every compiler of the package leaves
 * without helpers.
 */
export function guideBar(input: GuideBarInput): void {
    const scope = window as unknown as Record<string, unknown>;

    if (window.top !== window || scope[input.control] !== undefined) return;

    const host = document.createElement('ng-prism-guide');
    const shadow = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();

    host.id = input.id;
    host.style.setProperty('all', 'initial', 'important');
    for (const [name, value] of [
        ['display', 'block'],
        ['position', 'fixed'],
        ['top', '0'],
        ['bottom', 'auto'],
        ['left', '0'],
        ['right', '0'],
        ['z-index', '2147483647']
    ]) {
        host.style.setProperty(name, value, 'important');
    }
    sheet.replaceSync(
        [
            '.bar { box-sizing: border-box; display: flex; gap: 12px; align-items: center; min-height: 40px; padding: 6px 12px; color: #e8e6dc;',
            "  font: 13px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif; background: #262624; box-shadow: 0 1px 8px rgb(0 0 0 / 30%); }",
            '.message { flex: 1; margin: 0; }',
            'strong { font-weight: 600; }',
            'button { font: inherit; cursor: pointer; border-radius: 6px; }',
            '.take { padding: 5px 14px; font-weight: 600; color: #fff; background: #3b82f6; border: 0; }',
            '.take:hover { background: #2563eb; }',
            '.take:disabled { cursor: progress; opacity: 0.7; }',
            '.move { padding: 3px 9px; color: inherit; background: transparent; border: 1px solid #45443f; }',
            'button:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }'
        ].join('\n')
    );
    shadow.adoptedStyleSheets = [sheet];

    const bar = document.createElement('div');
    const message = document.createElement('p');
    const take = document.createElement('button');
    const move = document.createElement('button');

    bar.className = 'bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'ng-prism');
    message.className = 'message';
    take.type = 'button';
    take.className = 'take';
    take.textContent = input.button;
    move.type = 'button';
    move.className = 'move';
    bar.append(message, take, move);
    shadow.append(bar);

    let atBottom = false;
    let busy = false;

    function explain(text?: string): void {
        if (text === undefined) {
            const brand = document.createElement('strong');

            brand.textContent = 'ng-prism';
            message.replaceChildren(brand, input.text);
        } else {
            message.textContent = text;
        }
    }

    function place(): void {
        const label = atBottom ? 'Move this bar to the top' : 'Move this bar to the bottom';

        host.style.setProperty('top', atBottom ? 'auto' : '0', 'important');
        host.style.setProperty('bottom', atBottom ? '0' : 'auto', 'important');
        move.textContent = atBottom ? '↑' : '↓';
        move.title = label;
        move.setAttribute('aria-label', label);
    }

    function takePage(): void {
        const call = scope[input.binding];

        if (busy || typeof call !== 'function') return;
        busy = true;
        take.disabled = true;
        take.textContent = 'Taking this page …';
        Promise.resolve()
            .then(() => call())
            .catch(() => undefined)
            .then(() => {
                busy = false;
                take.disabled = false;
                take.textContent = input.button;
            });
    }

    for (const type of [
        'pointerdown',
        'pointerup',
        'mousedown',
        'mouseup',
        'click',
        'dblclick',
        'auxclick',
        'contextmenu',
        'touchstart',
        'touchend',
        'keydown',
        'keyup',
        'keypress',
        'focusin',
        'focusout'
    ]) {
        window.addEventListener(
            type,
            (event) => {
                if (event.target !== host) return;
                event.stopImmediatePropagation();
                if (type === 'pointerdown' || type === 'mousedown') event.preventDefault();
                if (type !== 'click') return;

                const click = event as MouseEvent;
                const hit = click.detail === 0 ? shadow.activeElement : shadow.elementFromPoint(click.clientX, click.clientY);
                const button = hit === null ? null : hit.closest('button');

                if (button === take) takePage();
                else if (button === move) {
                    atBottom = !atBottom;
                    place();
                }
            },
            true
        );
    }

    const control: GuideControl = {
        hide: () => host.remove(),
        show: (text) => {
            explain(text);
            if (!host.isConnected) document.documentElement.append(host);
        }
    };

    Object.defineProperty(window, input.control, { value: control, configurable: true });
    explain();
    place();

    const mount = (): void => {
        if (!host.isConnected) document.documentElement.append(host);
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
    else mount();
}

/** Takes the guide bar out of the page (`page.evaluate`, with `GUIDE_BAR.control`). */
export function hideGuide(control: string): void {
    const guide = (window as unknown as Record<string, GuideControl | undefined>)[control];

    if (guide !== undefined) guide.hide();
}

/** Puts the guide bar back with a message (`page.evaluate`). */
export function showGuide(input: { control: string; message: string }): void {
    const guide = (window as unknown as Record<string, GuideControl | undefined>)[input.control];

    if (guide !== undefined) guide.show(input.message);
}
