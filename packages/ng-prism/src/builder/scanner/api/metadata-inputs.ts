import ts from 'typescript';
import { findDecorator, getDecoratorArgument, memberKey } from '../ast-utils.js';
import type { ClassHierarchy } from '../class-hierarchy.js';

/**
 * Whether the class may have inputs or outputs that the scan does not read, which reads the members only (`input()`,
 * `model()`, `output()`, `@Input()`, `@Output()`): the `@Component` or `@Directive` of the class or of a base class has
 * an `inputs` or `outputs` property, in whatever form, or metadata that is no object literal the scan can read (a
 * constant, a call, a spread or a computed key), which may hold one. An output there can make a member a model, too.
 */
export function mayHaveMetadataInputs(hierarchy: ClassHierarchy): boolean {
    return hierarchy.classes.some(({ classDecl }) => {
        const decorator = findDecorator(classDecl, 'Component') ?? findDecorator(classDecl, 'Directive');
        const metadata = decorator && getDecoratorArgument(decorator);

        if (!metadata) return false;
        if (!ts.isObjectLiteralExpression(metadata)) return true;
        return metadata.properties.some((member) => {
            const key = memberKey(member);

            return key === null || key === 'inputs' || key === 'outputs';
        });
    });
}

/**
 * Whether a class of the hierarchy declares an input or an output on a get or set accessor, such as
 * `@Input() set value(v)`, which the scan does not read: `extractInputs()` and `extractOutputs()` read properties only.
 */
export function hasAccessorInputs(hierarchy: ClassHierarchy): boolean {
    return hierarchy.classes.some(({ classDecl }) =>
        classDecl.members.some((member) => ts.isAccessor(member) && (!!findDecorator(member, 'Input') || !!findDecorator(member, 'Output')))
    );
}
