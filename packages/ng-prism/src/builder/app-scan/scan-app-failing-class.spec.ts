import { join } from 'node:path';
import type ts from 'typescript';
import { scanApp } from './scan-app.js';

/** The class whose inputs cannot be read here, as a class of a real app that trips up the scanner would. */
const FAILING = 'BadgeComponent';

jest.mock('../scanner/input.extractor.js', () => {
    const actual = jest.requireActual('../scanner/input.extractor.js');

    return {
        ...actual,
        extractInputs: (classDecl: ts.ClassDeclaration, ...rest: unknown[]) => {
            if (classDecl.name?.text === FAILING) throw new Error('Cannot read this input.');
            return actual.extractInputs(classDecl, ...rest);
        }
    };
});

const APP_ROOT = join(__dirname, '__fixtures__', 'app');

describe('scanApp with a class it cannot read', () => {
    it('leaves out that class with a warning that names it, and keeps the others', () => {
        const { catalog, warnings } = scanApp({
            appRoot: APP_ROOT,
            tsconfig: join(APP_ROOT, 'tsconfig.json'),
            name: 'fixture-app',
            importFrom: join(APP_ROOT, '.ng-prism', 'prototype'),
            generatorVersion: '1.2.3'
        });
        const names = catalog.components.map(({ className }) => className);

        expect(names).not.toContain(FAILING);
        expect(names).toEqual(expect.arrayContaining(['ApplicationCardComponent', 'SecretComponent', 'ChipComponent']));
        expect(warnings).toContain(`${FAILING} (src/app/shared/badge.component.ts) is left out of the app's catalog: it cannot be read (Cannot read this input.).`);
        // Each entry keeps its own origin: none is shifted onto the class after the one left out.
        expect(catalog.components.find(({ className }) => className === 'SecretComponent')?.private).toEqual({
            declaredIn: 'SharedModule',
            file: 'src/app/shared/shared.module.ts'
        });
    });
});
