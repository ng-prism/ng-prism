import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Node, ObjectLiteralExpression, SourceFile } from 'typescript';
import type { PrototypeConfigStatic, RedactRule } from '../shared/prototype-config.types.js';
import { PrototypeSetupError } from './angular-project.js';

type TypeScript = typeof import('typescript');

/** The file in the app's root that configures the server. */
const CONFIG_FILE = 'ng-prism.prototype.ts';

/** The properties the server reads without running the file. `providers` is no part of them: it is code, and compiled later. */
const LITERAL_KEYS = ['styles', 'frame', 'scan'] as const;

/** What `readConfig` finds before the values are checked for their shape. */
interface RawConfig {
    hasProviders: boolean;
    styles?: unknown;
    frame?: unknown;
    scan?: unknown;
}

/** At most this many characters of the offending code go into a message. */
const SNIPPET_LENGTH = 60;

/**
 * Reads `ng-prism.prototype.ts` in `root` without running it: the TypeScript syntax tree of `export default { … }`, also
 * wrapped in `satisfies`, `as` or parentheses. `styles`, `frame` and `scan` have to be literal values (strings, numbers,
 * booleans, arrays and objects of them); `providers` may be any code, the result only notes that it is set.
 *
 * An app without the file gets the defaults: no providers, the styles of its build target, nothing redacted or excluded.
 *
 * @throws PrototypeSetupError when the file has no default export of an object literal, a literal is no literal, or a
 *         value has the wrong shape or a pattern is no regular expression.
 */
export function readPrototypeConfig(root: string, ts: TypeScript): PrototypeConfigStatic {
    const file = join(resolve(root), CONFIG_FILE);

    if (!existsSync(file)) return { hasProviders: false, frame: { redact: [] }, scan: { exclude: [] } };

    const reader = new LiteralReader(ts, ts.createSourceFile(file, readFileSync(file, 'utf-8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
    const values = reader.readConfig();

    return {
        file,
        hasProviders: values.hasProviders,
        ...(values.styles !== undefined && { styles: strings(values.styles, 'styles') }),
        frame: readFrame(values.frame),
        scan: readScan(values.scan)
    };
}

/** Evaluates the literal parts of a syntax tree: what it cannot evaluate without running the code is an error. */
class LiteralReader {
    constructor(
        private readonly ts: TypeScript,
        private readonly source: SourceFile
    ) {}

    /** The literal properties of the default export, as values, and whether it sets `providers`. */
    readConfig(): RawConfig {
        const { ts } = this;
        const object = this.defaultExport();
        const values: RawConfig = { hasProviders: false };

        for (const property of object.properties) {
            const key = ts.isSpreadAssignment(property) ? undefined : this.nameOf(property.name);

            if (key === undefined) throw this.notLiteral('The config', property);
            if (key === 'providers') values.hasProviders = true;
            else if (isLiteralKey(key)) {
                if (!ts.isPropertyAssignment(property)) throw this.notLiteral(`\`${key}\``, property);
                values[key] = this.evaluate(property.initializer, `\`${key}\``);
            }
        }
        return values;
    }

    private defaultExport(): ObjectLiteralExpression {
        const { ts } = this;

        for (const statement of this.source.statements) {
            if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
                const expression = this.unwrap(statement.expression);

                if (ts.isObjectLiteralExpression(expression)) return expression;
            }
        }
        throw new PrototypeSetupError(
            `${CONFIG_FILE} must export its config as \`export default { … }\`, an object literal, optionally followed by \`satisfies PrototypeConfig\`: the server reads it without running the file.`
        );
    }

    /** The value of a literal: `what` names the property it belongs to, for the message when it is none. */
    private evaluate(node: Node, what: string): unknown {
        const { ts } = this;
        const expression = this.unwrap(node);

        if (ts.isStringLiteralLike(expression)) return expression.text;
        if (ts.isNumericLiteral(expression)) return Number(expression.text);
        if (expression.kind === ts.SyntaxKind.TrueKeyword) return true;
        if (expression.kind === ts.SyntaxKind.FalseKeyword) return false;
        if (expression.kind === ts.SyntaxKind.NullKeyword) return null;
        if (ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(expression.operand))
            return -Number(expression.operand.text);
        if (ts.isArrayLiteralExpression(expression)) return expression.elements.map((element) => this.evaluate(element, what));
        if (ts.isObjectLiteralExpression(expression)) {
            const object: Record<string, unknown> = {};

            for (const property of expression.properties) {
                if (!ts.isPropertyAssignment(property)) throw this.notLiteral(what, property);

                const key = this.nameOf(property.name);

                if (key === undefined) throw this.notLiteral(what, property);
                object[key] = this.evaluate(property.initializer, what);
            }
            return object;
        }
        throw this.notLiteral(what, expression);
    }

    /** The expression inside `(…)`, `… as T`, `… satisfies T`, `<T>…` and `…!`. */
    private unwrap(node: Node): Node {
        const { ts } = this;
        let current = node;

        while (
            ts.isParenthesizedExpression(current) ||
            ts.isAsExpression(current) ||
            ts.isSatisfiesExpression(current) ||
            ts.isTypeAssertionExpression(current) ||
            ts.isNonNullExpression(current)
        ) {
            current = current.expression;
        }
        return current;
    }

    private nameOf(name: Node): string | undefined {
        const { ts } = this;

        return ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : undefined;
    }

    private notLiteral(what: string, node: Node): PrototypeSetupError {
        const line = this.source.getLineAndCharacterOfPosition(node.getStart(this.source)).line + 1;
        const code = node.getText(this.source).replace(/\s+/g, ' ');
        const snippet = code.length > SNIPPET_LENGTH ? `${code.slice(0, SNIPPET_LENGTH)}…` : code;

        return new PrototypeSetupError(`${what} must be written as literal values: the server reads them without running ${CONFIG_FILE} (line ${line}: ${snippet}).`);
    }
}

function isLiteralKey(key: string): key is (typeof LITERAL_KEYS)[number] {
    return (LITERAL_KEYS as readonly string[]).includes(key);
}

function readFrame(value: unknown): PrototypeConfigStatic['frame'] {
    if (value === undefined) return { redact: [] };
    if (!isObject(value)) throw invalid('frame must be an object with url and redact');

    const { url, redact } = value;

    if (url !== undefined && typeof url !== 'string') throw invalid('frame.url must be a string');
    if (redact !== undefined && !Array.isArray(redact)) throw invalid('frame.redact must be an array of rules');

    return { ...(url !== undefined && { url }), redact: (redact ?? []).map((rule, index) => readRule(rule, `frame.redact[${index}]`)) };
}

function readRule(rule: unknown, where: string): RedactRule {
    if (!isObject(rule)) throw invalid(`${where} must be an object with a pattern or a selector, and a replacement`);

    const { pattern, flags, selector, replacement } = rule;

    if ((pattern === undefined) === (selector === undefined)) throw invalid(`${where} needs a pattern or a selector, and not both`);
    if (typeof replacement !== 'string') throw invalid(`${where} needs a replacement string (an empty one removes the text)`);

    if (selector !== undefined) {
        if (typeof selector !== 'string' || selector === '') throw invalid(`${where}.selector must be a CSS selector`);
        return { selector, replacement };
    }

    if (typeof pattern !== 'string') throw invalid(`${where}.pattern must be a string, the source of a regular expression`);
    if (flags !== undefined && typeof flags !== 'string') throw invalid(`${where}.flags must be a string`);

    try {
        new RegExp(pattern, flags);
    } catch (error) {
        throw invalid(`${where}: ${JSON.stringify(pattern)} is not a valid regular expression (${error instanceof Error ? error.message : String(error)})`);
    }
    return { pattern, ...(flags !== undefined && { flags }), replacement };
}

function readScan(value: unknown): PrototypeConfigStatic['scan'] {
    if (value === undefined) return { exclude: [] };
    if (!isObject(value)) throw invalid('scan must be an object with exclude');

    return { exclude: value['exclude'] === undefined ? [] : strings(value['exclude'], 'scan.exclude') };
}

function strings(value: unknown, where: string): string[] {
    if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) throw invalid(`${where} must be an array of strings`);
    return value;
}

function invalid(message: string): PrototypeSetupError {
    return new PrototypeSetupError(`${CONFIG_FILE}: ${message}.`);
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
