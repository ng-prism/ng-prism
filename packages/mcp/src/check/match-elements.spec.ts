import { parseTemplate, TmplAstElement } from '@angular/compiler';
import type { CheckClass } from './check-view.js';
import { matchElements, matchesSelector } from './match-elements.js';

function checkClass(className: string, selector: string): CheckClass {
    return { library: 'my-lib', className, selector, kind: 'directive', standalone: true, inputs: [], outputs: [], valueAccessor: false };
}

const classes = [checkClass('XComponent', 'lib-x'), checkClass('SizeDirective', '[libSize]'), checkClass('TabDirective', 'ng-template[libTab]')];

function matched(template: string) {
    return matchElements(parseTemplate(template, 'template.html').nodes, classes);
}

/** Per matched element, what proves each class: `byElement`, and the bindings in `byBindings`. */
function evidence(template: string): string[][] {
    return matched(template).map((element) =>
        element.classes.map(({ checkClass: match, byElement, byBindings }) => `${match.className} ${byElement} [${byBindings.join(',')}]`)
    );
}

describe('matchElements', () => {
    it('tells a class matched by its custom element', () => {
        expect(evidence('<lib-x libSize></lib-x>')).toEqual([['XComponent true []', 'SizeDirective false []']]);
    });

    it('tells the bindings no DOM property explains, also an interpolation and one on a template', () => {
        expect(evidence('<div [libSize]="s"></div><div libSize="{{ s }}"></div>')).toEqual([['SizeDirective false [libSize]'], ['SizeDirective false [libSize]']]);
        expect(evidence('<ng-template [libTab]="t"></ng-template><ng-template libTab></ng-template>')).toEqual([
            ['TabDirective false [libTab]'],
            ['TabDirective false []']
        ]);
        expect(evidence('<div *libSize="s"></div><div *libSize></div>')).toEqual([['SizeDirective false [libSize]'], ['SizeDirective false []']]);
    });

    it('names what the matched selector names of the element', () => {
        expect(matched('<lib-x [libSize]="s"></lib-x>')[0].classes.map(({ names }) => names)).toEqual([['lib-x'], ['[libSize]']]);
    });

    it('lists the elements around an element, the nearest first, across blocks, but none of Angular', () => {
        const [element] = matched(
            '<section><ng-container><div *ngIf="a">@if (b) { <ng-template><span><lib-x></lib-x></span></ng-template> }</div></ng-container></section>'
        );

        expect(element.ancestors.map((ancestor) => ancestor.name)).toEqual(['span', 'div', 'section']);
    });
});

describe('matchElements and the explicit ng-template', () => {
    // `inExplicitTemplate` per matched element, in the order of the view.
    const inTemplate = (template: string) =>
        matched(template).map(({ node, inExplicitTemplate }) => [node instanceof TmplAstElement ? node.name : 'ng-template', inExplicitTemplate]);

    it('marks every element anywhere inside an explicit ng-template, blocks and nested templates included', () => {
        expect(
            inTemplate(
                '<lib-x></lib-x><ng-template libTab><div><lib-x></lib-x>@if (a) { <lib-x></lib-x> }</div><ng-template libTab><lib-x></lib-x></ng-template></ng-template>'
            )
        ).toEqual([
            ['lib-x', false],
            ['ng-template', false],
            ['lib-x', true],
            ['lib-x', true],
            ['ng-template', true],
            ['lib-x', true]
        ]);
    });

    it('does not mark the ng-template itself, nor an element in the template of a * directive', () => {
        expect(inTemplate('<ng-template libTab></ng-template><div *libSize="s"><lib-x></lib-x></div><lib-x *libSize="s"></lib-x>')).toEqual([
            ['ng-template', false],
            ['ng-template', false],
            ['lib-x', false],
            ['ng-template', false],
            ['lib-x', false]
        ]);
    });
});

describe('matchesSelector', () => {
    const element = (template: string) => parseTemplate(template, 'template.html').nodes[0] as TmplAstElement;

    it('matches an element against a selector list the way Angular does', () => {
        expect(matchesSelector(element('<lib-select></lib-select>'), 'lib-select, lib-combobox')).toBe(true);
        expect(matchesSelector(element('<div libList></div>'), '[libList]')).toBe(true);
        expect(matchesSelector(element('<lib-card></lib-card>'), 'lib-select')).toBe(false);
    });

    it('matches nothing for a selector it cannot read', () => {
        expect(matchesSelector(element('<div></div>'), '')).toBe(false);
    });
});
