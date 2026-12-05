import type { InputMeta } from '../../plugin/plugin.types.js';
import { StaticDate, staticDateSource } from '../scanner/static-date.js';

/** Stands in for a value that has no form the catalog can write. */
const UNWRITABLE: unique symbol = Symbol('ng-prism.unwritable');

/**
 * `value` with each date in the form the source wrote it, at any depth of an array or object. A `Date` the scan did not
 * read from `new Date(…)`, such as one a plugin made, is an instant and has no such form: it makes the whole value
 * {@link UNWRITABLE}.
 */
function writeDates(value: unknown): unknown {
    if (value instanceof StaticDate) return staticDateSource(value);
    if (value instanceof Date) return UNWRITABLE;

    if (Array.isArray(value)) {
        const items = value.map(writeDates);

        return items.includes(UNWRITABLE) ? UNWRITABLE : items;
    }
    if (typeof value === 'object' && value !== null) {
        const entries = Object.entries(value).map(([key, item]) => [key, writeDates(item)] as const);

        return entries.some(([, item]) => item === UNWRITABLE) ? UNWRITABLE : Object.fromEntries(entries);
    }
    return value;
}

/**
 * The default of an input as the catalog writes it. A catalog is committed and compared across machines, so a date in
 * it never names an instant, which depends on the time zone of the build: a `StaticDate` becomes the string
 * `new Date(<arguments as written>)`, and a default that holds any other `Date` is left out and marked unreadable, as
 * one the scan could not evaluate.
 */
export function catalogDefault({
    defaultValue,
    defaultUnreadable
}: Pick<InputMeta, 'defaultValue' | 'defaultUnreadable'>): Pick<InputMeta, 'defaultValue' | 'defaultUnreadable'> {
    const written = writeDates(defaultValue);

    return written === UNWRITABLE ? { defaultUnreadable: true } : { defaultValue: written, defaultUnreadable };
}
