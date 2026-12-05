import type { ClassDeclaration, Expression, Node, ObjectLiteralExpression, SourceFile } from 'typescript';

type TypeScript = typeof import('typescript');

/** What the hints read of a prototype: the parts of the `@Component` that its default export has. */
export interface PrototypeParts {
    /** The `template`, when it is a string or a template literal without substitutions. */
    template?: string;
    /**
     * The names in `imports`. What is no plain name (`...SHARED`, `RouterModule.forRoot()`, or `imports: SHARED`) stays as
     * its source text, a name no catalog has, so that the template check does not take the imports for complete.
     */
    imports: string[];
    /** The `styles`, each a string or a template literal without substitutions; a `styleUrl` is not read. */
    styles: string[];
    /** The line in the prototype where the template begins, from 1; not set when escapes make its lines differ from the file's. */
    templateLine?: number;
    /** The line in the prototype where the first of the styles begins, from 1, whatever its escapes. */
    stylesLine?: number;
    /**
     * The line in the prototype where each of the styles begins, from 1, parallel to `styles`; not set (`undefined`) for
     * a style whose escapes (`\n`, a line continuation) make its lines differ from the file's, since a line in it is
     * then no line of the file.
     */
    stylesLines: (number | undefined)[];
}

/**
 * The template, the imports and the styles of the component that the prototype exports as default, as far as they are
 * written out in the file: `export default class` as well as `export default Name;` and `export { Name as default }`.
 * Whatever the file computes (a template with `${}`, a constant, a `templateUrl`) is left out. A file without such a
 * component gives no template, no imports and no styles.
 *
 * `ts` is the TypeScript of the app (see `Toolchain`), which this package does not ship.
 */
export function readPrototypeParts(source: string, ts: TypeScript): PrototypeParts {
    const file = ts.createSourceFile('prototype.ts', source, ts.ScriptTarget.Latest, true);
    const metadata = componentMetadata(file, ts);
    const parts: PrototypeParts = { imports: [], styles: [], stylesLines: [] };

    if (metadata === undefined) return parts;

    const property = (name: string): Expression | undefined => propertyOf(metadata, name, ts);
    const template = property('template');
    const templateText = template === undefined ? undefined : literalText(template, ts);

    if (template !== undefined && templateText !== undefined) {
        parts.template = templateText;

        if (sameLines(template, templateText, file)) parts.templateLine = lineOf(template, file);
    }

    const imports = property('imports');

    if (imports !== undefined)
        parts.imports = ts.isArrayLiteralExpression(imports) ? imports.elements.map((element) => importName(element, file, ts)) : [imports.getText(file)];

    const styles = property('styles');
    const styleNodes = styles === undefined ? [] : ts.isArrayLiteralExpression(styles) ? [...styles.elements] : [styles];

    for (const node of styleNodes) {
        const text = literalText(node, ts);

        if (text === undefined) continue;
        if (parts.stylesLine === undefined) parts.stylesLine = lineOf(node, file);
        parts.styles.push(text);
        parts.stylesLines.push(sameLines(node, text, file) ? lineOf(node, file) : undefined);
    }
    return parts;
}

/** The object literal in the `@Component(…)` of the class that the file exports as default. */
function componentMetadata(file: SourceFile, ts: TypeScript): ObjectLiteralExpression | undefined {
    const exported = defaultExportedClass(file, ts);

    for (const { expression } of (exported && ts.getDecorators(exported)) ?? []) {
        if (!ts.isCallExpression(expression) || !ts.isIdentifier(expression.expression) || expression.expression.text !== 'Component') continue;

        const metadata = expression.arguments[0];

        return metadata !== undefined && ts.isObjectLiteralExpression(metadata) ? metadata : undefined;
    }
    return undefined;
}

/** The class with `export default`, or the one that `export default Name;` or `export { Name as default }` names. */
function defaultExportedClass(file: SourceFile, ts: TypeScript): ClassDeclaration | undefined {
    const classes = new Map<string, ClassDeclaration>();
    let exportedName: string | undefined;

    for (const statement of file.statements) {
        if (ts.isClassDeclaration(statement)) {
            const modifiers = ts.getModifiers(statement) ?? [];

            if (modifiers.some(({ kind }) => kind === ts.SyntaxKind.DefaultKeyword)) return statement;
            if (statement.name !== undefined) classes.set(statement.name.text, statement);
        } else if (ts.isExportAssignment(statement) && statement.isExportEquals !== true && ts.isIdentifier(statement.expression)) {
            exportedName = statement.expression.text;
        } else if (
            ts.isExportDeclaration(statement) &&
            statement.moduleSpecifier === undefined &&
            statement.exportClause !== undefined &&
            ts.isNamedExports(statement.exportClause)
        ) {
            const specifier = statement.exportClause.elements.find(({ name }) => name.text === 'default');

            if (specifier !== undefined) exportedName = (specifier.propertyName ?? specifier.name).text;
        }
    }
    return exportedName === undefined ? undefined : classes.get(exportedName);
}

/** The value of `name: …` in an object literal; a shorthand (`{ template }`) or a method has none that can be read. */
function propertyOf(object: ObjectLiteralExpression, name: string, ts: TypeScript): Expression | undefined {
    for (const property of object.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        if ((ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && property.name.text === name) return property.initializer;
    }
    return undefined;
}

/** The text of a string literal or a template literal without substitutions; `undefined` for anything else. */
function literalText(node: Node, ts: TypeScript): string | undefined {
    return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined;
}

/** A plain name as it is, anything else (a spread, a call, a member) as written. */
function importName(element: Expression, file: SourceFile, ts: TypeScript): string {
    return ts.isIdentifier(element) ? element.text : element.getText(file);
}

/** The line, from 1, where the literal starts. */
function lineOf(node: Node, file: SourceFile): number {
    return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
}

/** Whether the text of a literal has as many lines as its source: an escape (`\n`, a line continuation) makes them differ, so that a line in the text is no line of the file. */
function sameLines(node: Node, text: string, file: SourceFile): boolean {
    const lines = (value: string): number => value.split(/\r\n|\r|\n/).length;

    return lines(node.getText(file)) === lines(text);
}
