import { PRISM_CONTENT_INPUT } from '../../app/renderer/input-bindings.js';
import { generateCompositionSnippet, generateSnippet, subjectAttributes } from '../../app/renderer/snippet-generator.js';
import type { CatalogExample } from '../../catalog/index.js';
import type { ShowcaseImport, Variant } from '../../decorator/showcase.types.js';
import type { CompositionCase, ScannedComponent } from '../../plugin/plugin.types.js';

/** The one variant the styleguide renders a showcase without variants as. */
const IMPLICIT_VARIANT: Variant = { name: 'Default' };

/**
 * The usage examples of a component or directive: one per variant, or one `Default` for a showcase without variants.
 * Each is the snippet the code popover of the styleguide shows for the variant, with what the variant sets and nothing
 * the styleguide's controls added, plus the classes it needs imported.
 *
 * A composed variant is its case as the author wrote it, the subject's own inputs on the subject element, and brings
 * the classes the compositions of the showcase use. Any other variant is the class on its own element, or a directive
 * on its host.
 */
export function catalogExamples(component: ScannedComponent): CatalogExample[] {
    const { inputs, componentMeta, showcaseConfig } = component;
    const variants = showcaseConfig.variants?.length ? showcaseConfig.variants : [IMPLICIT_VARIANT];
    const directiveOptions = componentMeta.isDirective ? { host: showcaseConfig.host } : undefined;

    return variants.map((variant, index) => {
        const values = variant.inputs ?? {};
        // Every input the variant names is written, also one that equals its default.
        const explicitKeys = new Set(Object.keys(values));
        const composed = composedCase(component, index);
        // As the code popover does for a composed variant: the inputs its case does not bind are not written either.
        const unbound = new Set([...(composed?.unbound ?? []).map(({ name }) => name), PRISM_CONTENT_INPUT]);
        const template = composed
            ? generateCompositionSnippet(composed.template, subjectAttributes(inputs, values, explicitKeys, unbound))
            : generateSnippet(componentMeta.selector, inputs, values, explicitKeys, variant.content, directiveOptions);

        return {
            name: variant.name,
            ...(variant.description !== undefined && { description: variant.description }),
            template,
            imports: exampleImports(component, composed !== undefined)
        };
    });
}

/** The composition variant `index` renders in, `undefined` for a variant without one. */
function composedCase(component: ScannedComponent, index: number): CompositionCase | undefined {
    const composition = component.composition;
    const caseIndex = composition?.variantCases[index] ?? -1;

    return caseIndex < 0 ? undefined : composition?.cases[caseIndex];
}

/**
 * The classes an example imports: the subject from the entry point that exports it, then, for a composed variant, the
 * classes the compositions of the showcase use (which include a directive's object host), else a directive's object
 * host. A subject without an import path is left out: there is no module to name.
 */
function exampleImports(component: ScannedComponent, composed: boolean): ShowcaseImport[] {
    const { importPath, className, componentMeta, showcaseConfig } = component;
    const host = showcaseConfig.host;
    const objectHost = componentMeta.isDirective && host && typeof host === 'object' && !('template' in host) ? host.import : undefined;
    const listed: (ShowcaseImport | undefined)[] = [
        importPath === undefined ? undefined : { name: className, from: importPath },
        ...(composed ? (component.composition?.imports ?? []) : [objectHost])
    ];
    const seen = new Set<string>();

    return listed.filter((entry): entry is ShowcaseImport => {
        if (!entry?.name || !entry.from) return false;

        const key = `${entry.from} ${entry.name}`;

        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}
