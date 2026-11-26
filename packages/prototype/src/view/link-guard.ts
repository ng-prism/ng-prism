/**
 * Keeps the stage where it is when a link is clicked: a link of a prototype (an `<a href>` without a router) or of the
 * page of a frame (which keeps its links) would navigate the stage away from what it shows, to an address that the
 * sandbox and the host's policy do not let it load, and nothing would be left of it.
 *
 * A listener on `window` in the capture phase, before any of the app's, cancels the browser's default of every click on
 * `a[href]`, so that no listener of the app can keep it from doing so (with `stopPropagation`). The click itself goes on
 * to the app's listeners, so a `(click)` or a `routerLink` still runs.
 *
 * A link to an element of the same document (`href="#below"`) is no exception for the browser here: the stage is an
 * `iframe srcdoc`, whose links resolve against the address of the document around it (`about:blank#below`), so it
 * would leave the stage too. The guard jumps to the element itself (see {@link jumpTo}), once the click has been
 * through the app's listeners, unless one of them cancelled it, as a `href="#"` that stands for a button is cancelled.
 * It leaves the address as it is: a new `location.hash` fires the `hashchange` and `popstate` that a router listens
 * to, and Angular's would navigate to the stage's path, `srcdoc`, which no route matches (NG04002).
 */
export function installLinkGuard(window: Window): void {
    window.addEventListener(
        'click',
        (event) => {
            const target = event.target;
            const link = target instanceof Element ? target.closest('a[href]') : null;

            if (link === null) return;

            const href = link.getAttribute('href') ?? '';
            const cancel = event.preventDefault.bind(event);
            let cancelled = false;

            cancel();
            if (!href.startsWith('#')) return;
            // The event is cancelled already, so `defaultPrevented` cannot tell whether the app cancels it too: its calls are counted here.
            Object.defineProperty(event, 'preventDefault', {
                configurable: true,
                value: () => {
                    cancelled = true;
                    cancel();
                }
            });
            setTimeout(() => {
                if (!cancelled) jumpTo(window, href.slice(1));
            });
        },
        true
    );
}

/**
 * Scrolls to what a fragment of the document names, as the browser does for its address: the element with that id,
 * else the first element with that name, as it is and then percent-decoded (`#%C3%BCber` names `über`), else the top
 * of the document for `#` and `#top`. Nothing for a fragment that names nothing.
 */
function jumpTo(window: Window, fragment: string): void {
    const document = window.document;
    let decoded = fragment;

    try {
        decoded = decodeURIComponent(fragment);
    } catch {
        // Not percent-encoded as it should be: only as it is.
    }

    for (const name of fragment === '' ? [] : [fragment, decoded]) {
        const element = document.getElementById(name) ?? document.getElementsByName(name).item(0);

        if (element !== null) {
            element.scrollIntoView();
            return;
        }
    }
    if (fragment === '' || decoded.toLowerCase() === 'top') window.scrollTo(0, 0);
}
