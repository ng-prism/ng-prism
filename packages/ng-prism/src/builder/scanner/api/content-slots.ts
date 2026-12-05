import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseTemplate, type TmplAstContent, TmplAstRecursiveVisitor, tmplAstVisitAll } from '@angular/compiler';
import ts from 'typescript';
import { findDecorator, getDecoratorArgument, readDecoratorField } from '../ast-utils.js';

class ContentCollector extends TmplAstRecursiveVisitor {
    readonly contents: TmplAstContent[] = [];

    override visitContent(content: TmplAstContent): void {
        this.contents.push(content);
        super.visitContent(content);
    }
}

/**
 * The `select` of each `<ng-content>` in the template of a component, `'*'` for the one without, as Angular's
 * `ngContentSelectors` lists them, but in the order the template writes them: the compiler visits the `@empty` and
 * `@placeholder` blocks before the main ones. Slots inside control flow and `<ng-template>` count.
 *
 * `undefined` for what has no template to read: a directive, and a component whose `template` is no string literal,
 * whose `templateUrl` file cannot be read, or whose template Angular's parser rejects. A component that projects nothing
 * has `[]`.
 */
export function readContentSlots(classDecl: ts.ClassDeclaration, filePath: string): string[] | undefined {
    const template = readTemplate(classDecl, filePath);

    if (template === undefined) return undefined;

    const parsed = parseTemplate(template, filePath);

    if (parsed.errors) return undefined;

    const collector = new ContentCollector();

    tmplAstVisitAll(collector, parsed.nodes);

    return collector.contents.sort((a, b) => a.startSourceSpan.start.offset - b.startSourceSpan.start.offset).map(({ selector }) => selector);
}

/** The template as written: the `template` string, or the `templateUrl` file next to the component. */
function readTemplate(classDecl: ts.ClassDeclaration, filePath: string): string | undefined {
    const decorator = findDecorator(classDecl, 'Component');
    const metadata = decorator && getDecoratorArgument(decorator);

    // A spread could bring the template, or take the one written here away, from somewhere the scan does not read.
    if (!metadata || !ts.isObjectLiteralExpression(metadata) || metadata.properties.some(ts.isSpreadAssignment)) return undefined;

    const inline = readDecoratorField(metadata, 'template');

    if (typeof inline === 'string') return inline;

    const url = readDecoratorField(metadata, 'templateUrl');

    if (typeof url !== 'string') return undefined;

    try {
        return readFileSync(resolve(dirname(filePath), url), 'utf8');
    } catch {
        return undefined;
    }
}
