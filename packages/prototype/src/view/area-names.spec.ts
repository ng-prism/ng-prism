import { JSDOM } from 'jsdom';
import { areaName } from './area-names.js';

/** A fragment of a lifted page, as the stage holds it: the root `div.ngp-frame` in place of `body`. */
const PAGE = `
<div class="ngp-frame" data-ngp-id="n1">
    <header id="banner"><h1>Acme</h1></header>
    <div role="navigation" id="role-nav"><h2>Menu</h2></div>
    <nav id="nav"></nav>
    <main id="main">
        <h1>Candidates of Max Mustermann</h1>
        <app-candidates-page id="page">
            <section id="list"><div><h2>
                Open    positions
            </h2></div><h3>Second heading</h3></section>
            <article><header id="article-header"><h3>Card head</h3></header><footer id="article-footer"></footer></article>
            <app-empty-state id="empty"><h2>   </h2><p>Nothing here</p></app-empty-state>
            <h2 id="heading">Applications</h2>
            <div role="heading" aria-level="3" id="role-heading">Shortlist</div>
            <section id="long"><h2>A heading far too long to be shown whole as the label of an area in the stage</h2></section>
        </app-candidates-page>
    </main>
    <aside id="aside"><h2>Filters</h2></aside>
    <div role="search" id="role-search"></div>
    <search id="search"></search>
    <footer id="footer"></footer>
    <x id="custom-prefix-only"></x>
    <app- id="bare-prefix"></app->
    <div id="plain"><p>Text only</p></div>
    <ul role="list" id="role-list"><li>One</li></ul>
    <div role="dialog" id="role-dialog"><h2>Edit candidate</h2></div>
    <div role="tabpanel" id="role-tabpanel"></div>
    <div role="presentation" id="role-presentation"><h2>Inside</h2></div>
    <div role="bogus" id="role-unknown"></div>
</div>`;

describe('areaName', () => {
    const { document } = new JSDOM(`<!doctype html><body>${PAGE}</body>`).window;
    const name = (id: string): string => areaName(document.getElementById(id) as Element);

    it('names areas by landmark, heading and component tag', () => {
        // Landmarks first, by role or by tag, whatever heading they hold.
        expect(name('main')).toBe('Main content');
        expect(name('nav')).toBe('Navigation');
        expect(name('role-nav')).toBe('Navigation');
        expect(name('banner')).toBe('Header');
        expect(name('aside')).toBe('Sidebar');
        expect(name('footer')).toBe('Footer');
        expect(name('role-search')).toBe('Search');
        expect(name('search')).toBe('Search');
        // Then the text of the first heading in the element, or of the element itself, its white space collapsed.
        expect(name('list')).toBe('Open positions');
        expect(name('heading')).toBe('Applications');
        expect(name('role-heading')).toBe('Shortlist');
        // Then the component's tag without its prefix, as words; a heading without text does not count.
        expect(name('empty')).toBe('Empty State');
        // Then the tag.
        expect(name('plain')).toBe('div');
        expect(name('custom-prefix-only')).toBe('x');
        expect(name('bare-prefix')).toBe('app-');
    });

    it('names an area by its ARIA role after a landmark and before a heading, as words', () => {
        expect(name('role-list')).toBe('List');
        expect(name('role-dialog')).toBe('Dialog');
        expect(name('role-tabpanel')).toBe('Tab panel');
        // A role that says nothing of what the area is, or that ARIA does not know, does not count.
        expect(name('role-presentation')).toBe('Inside');
        expect(name('role-unknown')).toBe('div');
    });

    it('takes the first heading of a component before its tag', () => {
        expect(name('page')).toBe('Open positions');
    });

    it('names a header or a footer inside a section by its heading or tag, since it is no landmark there', () => {
        expect(name('article-header')).toBe('Card head');
        expect(name('article-footer')).toBe('footer');
    });

    it('shortens a long heading', () => {
        expect(name('long')).toBe('A heading far too long to be shown whole as the…');
        expect(name('long')).toHaveLength(48);
    });
});
