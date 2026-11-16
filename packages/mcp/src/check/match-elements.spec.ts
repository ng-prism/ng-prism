import { parseTemplate } from '@angular/compiler';
import type { CheckClass } from './check-view.js';
import { matchElements } from './match-elements.js';

function checkClass(className: string, selector: string): CheckClass {
    return { library: 'my-lib', className, selector, kind: 'directive', standalone: true, inputs: [], outputs: [], valueAccessor: false };
}

const classes = [checkClass('XComponent', 'lib-x'), checkClass('SizeDirective', '[libSize]'), checkClass('TabDirective', 'ng-template[libTab]')];

function anchoring(template: string): string[][] {
    return matchElements(parseTemplate(template, 'template.html').nodes, classes).map((element) =>
        element.classes.map(({ checkClass: matched, anchored }) => `${matched.className} ${anchored}`)
    );
}

describe('matchElements', () => {
    it('anchors a class by its custom element', () => {
        expect(anchoring('<lib-x libSize></lib-x>')).toEqual([['XComponent true', 'SizeDirective false']]);
    });

    it('anchors a class by a binding no DOM property explains, also an interpolation and one on a template', () => {
        expect(anchoring('<div [libSize]="s"></div><div libSize="{{ s }}"></div>')).toEqual([['SizeDirective true'], ['SizeDirective true']]);
        expect(anchoring('<ng-template [libTab]="t"></ng-template><ng-template libTab></ng-template>')).toEqual([['TabDirective true'], ['TabDirective false']]);
        expect(anchoring('<div *libSize="s"></div><div *libSize></div>')).toEqual([['SizeDirective true'], ['SizeDirective false']]);
    });
});
