import { findMocks } from './mocks.js';

describe('findMocks', () => {
    it('finds the mocks of a template', () => {
        expect(findMocks('<div data-prism-mock="ApplicationCardComponent"></div>')).toEqual(['ApplicationCardComponent']);
    });

    it('lists each mock once, in the order the template has them', () => {
        const template = [
            '<section data-prism-mock="BadgeComponent">',
            "    <article data-prism-mock='CardComponent'></article>",
            '    <article class="x" data-prism-mock="BadgeComponent"></article>',
            '</section>'
        ].join('\n');

        expect(findMocks(template)).toEqual(['BadgeComponent', 'CardComponent']);
    });

    it('takes an unquoted value and trims the others', () => {
        expect(findMocks('<p data-prism-mock=CardComponent></p><p data-prism-mock=" BadgeComponent "></p>')).toEqual(['CardComponent', 'BadgeComponent']);
    });

    it('leaves out a binding, which has no class name to read, and an empty value', () => {
        expect(findMocks('<p [attr.data-prism-mock]="name"></p><p data-prism-mock=""></p><p data-prism-mock></p>')).toEqual([]);
    });

    it('finds none in a template without a mock', () => {
        expect(findMocks('<lib-button>Save</lib-button>')).toEqual([]);
    });
});
