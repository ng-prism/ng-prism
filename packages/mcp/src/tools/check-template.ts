import { checkTemplate } from '../check/check-template.js';
import { checkViewFromCatalogs } from '../check/check-view.js';
import type { Finding } from '../check/findings.js';
import type { DiscoveredCatalog } from '../discovery/find-catalogs.js';

export interface CheckTemplateResult {
    findings: Finding[];
    /** Set when the template was not checked, so that no finding is not taken for a clean template. */
    note?: string;
}

/**
 * The findings for `template` against the components and directives of all the catalogs. `imports` are the names in the
 * `imports` of the standalone component that holds the template.
 */
export function checkTemplateTool(catalogs: DiscoveredCatalog[], { template, imports }: { template: string; imports?: string[] }): CheckTemplateResult {
    if (catalogs.length === 0) {
        return { findings: [], note: 'No catalogs were found, so nothing was checked. See the instructions of this server for how a library gets one.' };
    }

    const view = checkViewFromCatalogs(catalogs.map(({ catalog }) => catalog));

    return { findings: checkTemplate(template, view, imports === undefined ? {} : { imports }) };
}
