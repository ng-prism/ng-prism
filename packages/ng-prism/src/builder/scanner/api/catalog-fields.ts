import type ts from 'typescript';
import type { ComponentApi } from '../../../plugin/plugin.types.js';
import { findDecorator, getDecoratorArgument, readDecoratorField } from '../ast-utils.js';
import { type ClassHierarchy, inheritsUnlistedBindings } from '../class-hierarchy.js';
import { readContentSlots } from './content-slots.js';
import { readFormsSupport } from './forms-support.js';
import { readHostDirectives } from './host-directives.js';
import { hasAccessorInputs, mayHaveMetadataInputs } from './metadata-inputs.js';

/**
 * The fields of a component's API that only the catalog uses: `contentSlots`, `forms`, `inputsIncomplete`,
 * `hostDirectives` and `exportAs`, each left out when it does not hold or cannot be read, so that an API without them
 * says the class has no value accessor and no other inputs. They come on top of what `extractComponentApi()` reads.
 */
export function readCatalogFields(
    classDecl: ts.ClassDeclaration,
    hierarchy: ClassHierarchy,
    filePath: string,
    checker: ts.TypeChecker
): Pick<ComponentApi, 'contentSlots' | 'forms' | 'inputsIncomplete' | 'hostDirectives' | 'exportAs'> {
    const contentSlots = readContentSlots(classDecl, filePath);
    const forms = readFormsSupport(hierarchy);
    const { inputs, outputs, unreadable } = readHostDirectives(classDecl, checker);
    const exportAs = readExportAs(classDecl, checker);

    return {
        ...(contentSlots && { contentSlots }),
        ...(forms && { forms }),
        ...((mayHaveMetadataInputs(hierarchy) || hasAccessorInputs(hierarchy) || inheritsUnlistedBindings(classDecl, checker) || unreadable) && {
            inputsIncomplete: true as const
        }),
        ...((inputs.length > 0 || outputs.length > 0) && { hostDirectives: { inputs, outputs } }),
        ...(exportAs.length > 0 && { exportAs })
    };
}

/** The names of `exportAs` in the class's own `@Component` or `@Directive`, `'a, b'` as `['a', 'b']`: Angular does not inherit it. */
function readExportAs(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): string[] {
    const decorator = findDecorator(classDecl, 'Component') ?? findDecorator(classDecl, 'Directive');
    const metadata = decorator && getDecoratorArgument(decorator);
    const exportAs = metadata && readDecoratorField(metadata, 'exportAs', checker);

    return typeof exportAs === 'string'
        ? exportAs
              .split(',')
              .map((name) => name.trim())
              .filter((name) => name !== '')
        : [];
}
