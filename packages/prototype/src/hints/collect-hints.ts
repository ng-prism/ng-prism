import { checkTemplateTool, type DiscoveredCatalog, type TokenHit } from '@ng-prism/mcp';
import type { StyleLanguage } from '../app/angular-project.js';
import type { CompilerMessage } from '../compile/diagnostics.js';
import type { Hint } from '../shared/view-protocol.js';
import type { PrototypeParts } from './prototype-parts.js';
import { tokenHints } from './token-hints.js';

// The view shows the hints, so their type lives with what the server hands the view.
export type { Hint } from '../shared/view-protocol.js';

/**
 * The hints for a prototype that compiled: the findings of the template check first, since they are the ones that name
 * something wrong, then the warnings of the compiler, then the tokens that a hard value of the styles equals, each with
 * the line of the declaration that has the value.
 *
 * A template finding reads `error: …`, `warning: …` or `hint: …` (its severity), with what the finding says to write instead
 * at the end; it carries the line of the prototype's file when the template's own line is known. A prototype without
 * a template has no template hints. `styleLanguage` is that of the prototype's styles (see
 * `AngularProject.prototypeStyleLanguage`): only SCSS and Sass can use an SCSS token.
 */
export function collectHints({
    parts,
    catalogs,
    compilerWarnings,
    styleLanguage
}: {
    parts: PrototypeParts;
    catalogs: DiscoveredCatalog[];
    compilerWarnings: CompilerMessage[];
    styleLanguage: StyleLanguage;
}): Hint[] {
    const scss = styleLanguage === 'scss' || styleLanguage === 'sass';

    return [
        ...templateHints(parts, catalogs),
        ...compilerWarnings.map(compilerHint),
        ...tokenHints(parts.styles, catalogTokens(catalogs), { scss }).map(({ sheet, line, ...hint }) => {
            const start = parts.stylesLines[sheet];

            // The line counts in the stylesheet, whose first line is the one its literal begins on; a style that has none (see `stylesLines`) gives its hints none.
            return start === undefined ? hint : { ...hint, line: start + line - 1 };
        })
    ];
}

function templateHints({ template, imports, templateLine }: PrototypeParts, catalogs: DiscoveredCatalog[]): Hint[] {
    if (template === undefined) return [];

    const { findings, note } = checkTemplateTool(catalogs, { template, imports });
    const hints = findings.map(({ severity, message, fix, line }): Hint => ({
        kind: 'template',
        message: `${severity}: ${message}${fix === undefined ? '' : ` Fix: ${fix}`}`,
        // The finding's line counts in the template, whose first line is the one the literal begins on.
        ...(templateLine !== undefined && { line: templateLine + line - 1 })
    }));

    // Nothing was checked: a missing finding must not read as a clean template.
    return note === undefined ? hints : [...hints, { kind: 'template', message: `hint: ${note}` }];
}

function compilerHint({ message, line, code }: CompilerMessage): Hint {
    return { kind: 'compiler', message: `warning${code === undefined ? '' : ` ${code}`}: ${message}`, ...(line !== undefined && { line }) };
}

/**
 * The tokens of all catalogs, in their order. They are read from `catalog.tokens` and not through `getTokens`, which
 * hands out 500 at most and has no way to ask for the rest: a library may have more tokens than that, and a hint is
 * only as good as the tokens it compared with. An entry that has no name, value or usage is skipped, so that a hand-edited
 * catalog does not crash the hints.
 */
function catalogTokens(catalogs: DiscoveredCatalog[]): TokenHit[] {
    return catalogs.flatMap(({ catalog }) =>
        (catalog.tokens ?? [])
            .filter(({ name, value, usage }) => typeof name === 'string' && typeof value === 'string' && typeof usage === 'string')
            .map((token) => ({ library: catalog.library.name, ...token }))
    );
}
