import type { ParseSourceSpan } from '@angular/compiler';

export type FindingRule =
    | 'unknown-value'
    | 'bare-boolean'
    | 'missing-required'
    | 'unknown-input'
    | 'missing-import'
    | 'forms-binding'
    | 'deprecated'
    | 'experimental'
    | 'part-outside-parent'
    | 'parse-error';

/**
 * What the check found in a template. `error` only for what follows from the template and the catalog, `warning` for
 * what works but should not be used, `hint` for what is likely wrong but may be right, with the reason in `message`.
 */
export interface Finding {
    rule: FindingRule;
    severity: 'error' | 'warning' | 'hint';
    /** 1-based, like an editor counts. */
    line: number;
    /** 1-based, like an editor counts. */
    column: number;
    message: string;
    /** What to write instead, where the finding says it for sure. */
    fix?: string;
}

/** A finding at the start of `span`. */
export function findingAt(span: ParseSourceSpan, rule: FindingRule, severity: Finding['severity'], message: string, fix?: string): Finding {
    return { rule, severity, line: span.start.line + 1, column: span.start.col + 1, message, ...(fix !== undefined && { fix }) };
}
