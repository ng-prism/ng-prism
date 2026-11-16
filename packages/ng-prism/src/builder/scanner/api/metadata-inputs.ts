import ts from 'typescript';
import { findDecorator, getDecoratorArgument, memberKey } from '../ast-utils.js';
import type { ClassHierarchy } from '../class-hierarchy.js';

/**
 * Whether the class may have inputs that the scan does not read, which reads `input()`, `model()` and `@Input()`
 * members only: the `@Component` or `@Directive` of the class or of a base class has an `inputs` property, in whatever
 * form, or metadata that is no object literal the scan can read (a constant, a call, a spread or a computed key), which
 * may hold one.
 */
export function mayHaveMetadataInputs(hierarchy: ClassHierarchy): boolean {
    return hierarchy.classes.some(({ classDecl }) => {
        const decorator = findDecorator(classDecl, 'Component') ?? findDecorator(classDecl, 'Directive');
        const metadata = decorator && getDecoratorArgument(decorator);

        if (!metadata) return false;
        if (!ts.isObjectLiteralExpression(metadata)) return true;
        return metadata.properties.some((member) => {
            const key = memberKey(member);

            return key === null || key === 'inputs';
        });
    });
}
