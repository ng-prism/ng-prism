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
 * would leave the stage too. The guard jumps to the element itself, by the stage's own address (`location.hash`), once
 * the click has been through the app's listeners, unless one of them cancelled it, as a `href="#"` that stands for a
 * button is cancelled.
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
                if (!cancelled) window.location.hash = href;
            });
        },
        true
    );
}
