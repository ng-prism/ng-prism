import type ts from 'typescript';
import type { ComponentApi } from '../../../plugin/plugin.types.js';
import type { ClassHierarchy } from '../class-hierarchy.js';
import { readContentSlots } from './content-slots.js';
import { readFormsSupport } from './forms-support.js';
import { hasAccessorInputs, mayHaveMetadataInputs } from './metadata-inputs.js';

/**
 * The fields of a component's API that only the catalog uses: `contentSlots`, `forms` and `inputsIncomplete`, each
 * left out when it does not hold or cannot be read, so that an API without them says the class has no value accessor
 * and no other inputs. They come on top of what `extractComponentApi()` reads.
 */
export function readCatalogFields(
    classDecl: ts.ClassDeclaration,
    hierarchy: ClassHierarchy,
    filePath: string
): Pick<ComponentApi, 'contentSlots' | 'forms' | 'inputsIncomplete'> {
    const contentSlots = readContentSlots(classDecl, filePath);
    const forms = readFormsSupport(hierarchy);

    return {
        ...(contentSlots && { contentSlots }),
        ...(forms && { forms }),
        ...((mayHaveMetadataInputs(hierarchy) || hasAccessorInputs(hierarchy)) && { inputsIncomplete: true as const })
    };
}
