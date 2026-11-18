/** The buttons that submit their form. */
const SUBMITTERS = 'button[type="submit"], button:not([type]), input[type="submit"], input[type="image"]';

/** The fields in which Enter submits the form (implicit submission). */
const SINGLE_LINE = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'date', 'month', 'week', 'time', 'datetime-local', 'number']);

/**
 * Lets forms submit in a document sandboxed without `allow-forms`, such as the stage: there the browser fires no
 * `submit` at all, so `(ngSubmit)` and `(submit)` would never run. A click on a submit button and Enter in a field of a
 * form (both seen in the capture phase, before the app's own listeners can stop them) dispatch a `submit` event instead,
 * which the app's listeners handle like a real one and which navigates nowhere. A real `submit`, where the sandbox
 * allows one after all, is cancelled, so that the document stays.
 *
 * As in a browser, the button's own click listeners run first, and a form that is invalid and not `novalidate` shows
 * its messages instead of submitting.
 */
export function installSubmitShim(document: Document): void {
    document.addEventListener(
        'click',
        (event) => {
            const submitter = submitterOf(event);
            const form = submitter?.form;

            if (submitter === undefined || form === null || form === undefined || submitter.disabled) return;
            // Keeps the browser from submitting (where it would) or from logging the blocked submission (where not).
            event.preventDefault();
            // After the click's own listeners, as the browser submits after them.
            setTimeout(() => submit(form, submitter));
        },
        true
    );
    document.addEventListener(
        'keydown',
        (event) => {
            const field = event.target;

            if (event.key !== 'Enter' || event.isComposing || !(field instanceof HTMLInputElement) || !SINGLE_LINE.has(field.type) || field.form === null) return;

            const form = field.form;
            const button = defaultButton(form);

            event.preventDefault();
            if (button !== undefined) {
                // As the browser does: a click on the form's default button, which the click listener above turns into the submit.
                if (!button.disabled) button.click();
            } else if (blockingFields(form) <= 1) {
                setTimeout(() => submit(form, null));
            }
        },
        true
    );
    document.addEventListener(
        'submit',
        (event) => {
            if (event.isTrusted) event.preventDefault();
        },
        true
    );
}

type Submitter = HTMLButtonElement | HTMLInputElement;

/** The submit button that a click went to, also from an element inside it (an icon in a button). */
function submitterOf(event: Event): Submitter | undefined {
    for (const target of event.composedPath()) {
        if ((target instanceof HTMLButtonElement || target instanceof HTMLInputElement) && target.matches(SUBMITTERS)) return target;
    }
    return undefined;
}

function submit(form: HTMLFormElement, submitter: Submitter | null): void {
    const validate = !form.noValidate && !(submitter?.formNoValidate ?? false);

    if (validate && !form.reportValidity()) return;
    form.dispatchEvent(new SubmitEvent('submit', { cancelable: true, bubbles: true, submitter }));
}

/** The form's first submit button in tree order, as the browser picks it for Enter. */
function defaultButton(form: HTMLFormElement): Submitter | undefined {
    return [...form.elements].find(
        (element): element is Submitter => (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) && element.matches(SUBMITTERS)
    );
}

/** How many fields keep Enter from submitting a form without a submit button: more than one, and it does not. */
function blockingFields(form: HTMLFormElement): number {
    return [...form.elements].filter((element) => element instanceof HTMLInputElement && SINGLE_LINE.has(element.type)).length;
}
