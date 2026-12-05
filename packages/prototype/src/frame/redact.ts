import type { RedactRule } from '../shared/prototype-config.types.js';

/**
 * Replaces in `text` what the `pattern` rules of the app's config match, each rule in turn and every match of it (the
 * global flag is added to the rule's `flags`). `selector` rules replace the text of elements and need the page: they are
 * applied in the browser, by the lift.
 *
 * The lift also sends this function into the page as source (`redactText.toString()`), where it redacts the clone of
 * the page before anything of it leaves the browser. So it uses nothing outside itself, and only syntax that every
 * compiler of the package leaves without helpers: no object spread, no class.
 */
export function redactText(text: string, rules: readonly RedactRule[]): string {
    let result = text;

    for (const rule of rules) {
        if (!('pattern' in rule)) continue;

        const flags = rule.flags ?? '';

        result = result.replace(new RegExp(rule.pattern, flags.includes('g') ? flags : `${flags}g`), rule.replacement);
    }
    return result;
}
