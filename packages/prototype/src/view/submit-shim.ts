/** The buttons that submit their form. */
const SUBMITTERS = 'button[type="submit"], button:not([type]), input[type="submit"], input[type="image"]';

/** The single-line fields: Enter in one submits its form; more than one of them in a form without a submit button keeps it from that. */
const SINGLE_LINE = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'date', 'month', 'week', 'time', 'datetime-local', 'number']);

type Submitter = HTMLButtonElement | HTMLInputElement;

/**
 * Lets forms submit in a document sandboxed without `allow-forms`, such as the stage: there the browser fires no
 * `submit` at all, so `(ngSubmit)` and `(submit)` would never run. The shim dispatches a `submit` event instead, which
 * the app's listeners handle like a real one and which navigates nowhere.
 *
 * The app's own listeners decide first, as in a browser:
 * - A click on a submit button becomes a `submit` once it has gone through the app's listeners, unless one of them
 *   cancelled it. Enter in a field of a form with a submit button is left to the browser, which clicks the form's
 *   default button (implicit submission, sandboxed or not) unless the app cancelled the key, as a chip input or an
 *   autocomplete does; that click takes the same way.
 * - Enter in the one single-line field of a form without a submit button, which the browser would submit without a
 *   click, becomes a `submit` the same way, unless the app cancelled the key.
 *
 * At the end of their way through the page (a listener on `window`, after the app's), the shim cancels such a click or
 * key itself, so that the browser does not try to submit, which the sandbox blocks with an error in the console; the
 * shim tells that cancel from the app's. A real `submit`, where the sandbox allows one after all, is cancelled, so that
 * the document stays.
 */
export function installSubmitShim(window: Window): void {
    const { document } = window;
    /** The events the shim cancelled itself, which the app did not. */
    const cancelledByShim = new WeakSet<Event>();

    /** Once the event has gone through every listener: the `submit`, unless the app cancelled the event. */
    const submitAfter = (event: Event, form: HTMLFormElement, submitter: Submitter | null): void => {
        setTimeout(() => {
            if (event.defaultPrevented && !cancelledByShim.has(event)) return;
            submit(form, submitter);
        });
    };
    const cancelAtTheEnd = (event: Event): void => {
        if (event.defaultPrevented) return;
        event.preventDefault();
        cancelledByShim.add(event);
    };

    document.addEventListener(
        'click',
        (event) => {
            const submitter = submitterOf(event);

            if (submitter?.form !== null && submitter?.form !== undefined && !submitter.disabled) submitAfter(event, submitter.form, submitter);
        },
        true
    );
    window.addEventListener('click', (event) => {
        if (submitterOf(event)?.form) cancelAtTheEnd(event);
    });
    document.addEventListener(
        'keydown',
        (event) => {
            const form = submittedWithoutClick(event);

            if (form !== undefined) submitAfter(event, form, null);
        },
        true
    );
    window.addEventListener('keydown', (event) => {
        if (submittedWithoutClick(event) !== undefined) cancelAtTheEnd(event);
    });
    document.addEventListener(
        'submit',
        (event) => {
            if (event.isTrusted) event.preventDefault();
        },
        true
    );
}

/** The submit button that a click went to, also from an element inside it (an icon in a button). */
function submitterOf(event: Event): Submitter | undefined {
    for (const target of event.composedPath()) {
        if ((target instanceof HTMLButtonElement || target instanceof HTMLInputElement) && target.matches(SUBMITTERS)) return target;
    }
    return undefined;
}

/**
 * The form that Enter submits without a click: one without a submit button, with the key in its only single-line field.
 * In a form with a submit button, Enter is a click on that button, which the browser makes itself.
 */
function submittedWithoutClick(event: KeyboardEvent): HTMLFormElement | undefined {
    const field = event.composedPath()[0];

    if (event.key !== 'Enter' || event.isComposing || !(field instanceof HTMLInputElement) || !SINGLE_LINE.has(field.type) || field.form === null) return undefined;

    const elements = [...field.form.elements];
    const hasSubmitter = elements.some((element) => (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) && element.matches(SUBMITTERS));
    const singleLine = elements.filter((element) => element instanceof HTMLInputElement && SINGLE_LINE.has(element.type));

    return hasSubmitter || singleLine.length > 1 ? undefined : field.form;
}

/** Submits as the browser would: a form that is invalid and not `novalidate` shows its messages instead. */
function submit(form: HTMLFormElement, submitter: Submitter | null): void {
    const validate = !form.noValidate && !(submitter?.formNoValidate ?? false);

    if (validate && !form.reportValidity()) return;
    form.dispatchEvent(new SubmitEvent('submit', { cancelable: true, bubbles: true, submitter }));
}
