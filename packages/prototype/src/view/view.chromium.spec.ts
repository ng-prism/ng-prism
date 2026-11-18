import { join } from 'node:path';
import type { McpUiStyles } from '@modelcontextprotocol/ext-apps';
import type { Locator } from 'playwright';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { type HostSim, openHostSim, type ShownView } from '../__test-utils__/host-sim.js';
import { write } from '../__test-utils__/tree.js';
import type { PrototypeView } from '../shared/view-protocol.js';

/** A prototype file: one standalone component as the default export, the lines given as they are. */
function prototype(...lines: string[]): string {
    return [...lines, ''].join('\n');
}

/**
 * A form with a library button and a library icon (which needs the setup of the library's catalog), the app's title
 * (which `ng-prism.prototype.ts` provides), a hard `padding: 16px` (a token hint) and a mock.
 */
const SIGN_UP = prototype(
    "import { Component, inject, signal } from '@angular/core';",
    "import { FormsModule } from '@angular/forms';",
    "import { ButtonComponent } from 'fixture-lib';",
    "import { IconComponent } from 'fixture-lib/icons';",
    "import { APP_TITLE } from '../../../src/app/tokens';",
    '',
    '@Component({',
    "    selector: 'proto-sign-up',",
    '    imports: [FormsModule, ButtonComponent, IconComponent],',
    '    template: `',
    '        <section class="sign-up">',
    '            <h1>{{ title }}</h1>',
    '            <form (ngSubmit)="status.set(\'Submitted\')">',
    '                <label>Email <input name="email" [(ngModel)]="email" /></label>',
    '                <button type="submit">Send</button>',
    '                <lib-button variant="secondary"><lib-icon name="star" /> Later</lib-button>',
    '            </form>',
    '            <p class="status">{{ status() }}</p>',
    '            <div data-prism-mock="ApplicationCardComponent">Jane Doe · Applied</div>',
    '        </section>',
    '    `,',
    "    styles: ['.sign-up { padding: 16px; }']",
    '})',
    'export default class Prototype {',
    '    protected readonly title = inject(APP_TITLE);',
    "    protected readonly status = signal('Not sent');",
    "    protected email = '';",
    '}'
);

/** Reads the storage while its module loads (`src/app/saved-filter.ts`, written by the spec), as apps do for saved settings. */
const SAVED_FILTER = prototype(
    "import { Component } from '@angular/core';",
    "import { SAVED_FILTER, VISITED } from '../../../src/app/saved-filter';",
    '',
    "@Component({ selector: 'proto-filter', template: '<p>Filter: {{ filter }}, visited: {{ visited }}</p>' })",
    'export default class Prototype {',
    '    protected readonly filter = SAVED_FILTER;',
    '    protected readonly visited = VISITED;',
    '}'
);

const THROWS_ON_MOUNT = prototype(
    "import { Component } from '@angular/core';",
    '',
    "@Component({ selector: 'proto-broken', template: '<p>Never shown</p>' })",
    'export default class Prototype {',
    '    constructor() {',
    "        throw new Error('The prototype broke on purpose.');",
    '    }',
    '}'
);

const THROWS_ON_LOAD = prototype(
    "import { Component } from '@angular/core';",
    '',
    "if (typeof document === 'object') throw new Error('The bundle broke while it loaded.');",
    '',
    "@Component({ selector: 'proto-broken', template: '<p>Never shown</p>' })",
    'export default class Prototype {}'
);

/**
 * Forms whose listeners decide about a submit: an input that takes Enter for itself (a chip input, an autocomplete), a
 * submit button whose click the app cancels, a plain button, a form without a submit button and with a textarea, and
 * the form "Marks", whose click on "Mark" lands in the log last and so shows that nothing else is still on its way.
 */
const FORMS = prototype(
    "import { Component, signal } from '@angular/core';",
    "import { FormsModule } from '@angular/forms';",
    '',
    '@Component({',
    "    selector: 'proto-forms',",
    '    imports: [FormsModule],',
    '    template: `',
    '        <form (ngSubmit)="log(\'chips\')">',
    '            <input aria-label="Chip" name="chip" ngModel (keydown.enter)="$event.preventDefault(); chips.set(chips() + 1)" />',
    '            <button type="submit">Save chips</button>',
    '        </form>',
    '        <form (ngSubmit)="log(\'cancelled\')">',
    '            <button type="submit" (click)="$event.preventDefault()">Not now</button>',
    '            <button type="button" (click)="clicked.set(true)">Just a button</button>',
    '        </form>',
    '        <form (ngSubmit)="log(\'search\')">',
    '            <input aria-label="Query" name="query" ngModel />',
    '            <textarea aria-label="Note" name="note" ngModel></textarea>',
    '        </form>',
    '        <form (ngSubmit)="log(\'mark\')"><button type="submit">Mark</button></form>',
    '        <p>Chips: {{ chips() }}, clicked: {{ clicked() }}</p>',
    '        <p class="submits">Submits: {{ submits().join(\', \') }}</p>',
    '    `',
    '})',
    'export default class Prototype {',
    '    protected readonly chips = signal(0);',
    '    protected readonly clicked = signal(false);',
    '    protected readonly submits = signal<string[]>([]);',
    '',
    '    protected log(form: string): void {',
    '        this.submits.update((all) => [...all, form]);',
    '    }',
    '}'
);

/** A prototype whose content grows by 600px on "More", with `globalCss` as global styles of the stage (`ViewEncapsulation.None`). */
function growing(globalCss: string): string {
    return prototype(
        "import { Component, signal, ViewEncapsulation } from '@angular/core';",
        '',
        '@Component({',
        "    selector: 'proto-grows',",
        '    encapsulation: ViewEncapsulation.None,',
        `    styles: [${JSON.stringify(globalCss)}],`,
        '    template: \'<button type="button" (click)="more.set(true)">More</button>@if (more()) {<div style="height: 600px">More content</div>}\'',
        '})',
        'export default class Prototype {',
        '    protected readonly more = signal(false);',
        '}'
    );
}

/** Angular Material's global styles (`ng add`) for the prototypes below, which give them as global styles of their own. */
const MATERIAL_GLOBALS = 'html, body { height: 100%; } body { margin: 0; padding: 0; }';

/**
 * An expansion panel as Material 22 builds one: the body opens by a transition of `grid-template-rows`, after a class
 * changed; the height grows over frames in which the DOM does not change. The host element is inline, as Angular's are.
 * The transition starts 100 ms after the class changed, so that no measure that the class change caused sees it begin
 * (which, by timing, starts a chain of measures through the stage's own resizes under `height: 100%`).
 */
const EXPANSION_PANEL = prototype(
    "import { Component, signal, ViewEncapsulation } from '@angular/core';",
    '',
    '@Component({',
    "    selector: 'proto-panel',",
    '    encapsulation: ViewEncapsulation.None,',
    '    styles: [',
    `        ${JSON.stringify(MATERIAL_GLOBALS)},`,
    "        '.wrapper { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 225ms 100ms; }',",
    "        '.wrapper > div { overflow: hidden; }',",
    "        '.expanded .wrapper { grid-template-rows: 1fr; }'",
    '    ],',
    '    template: `',
    '        <div class="panel" [class.expanded]="open()">',
    '            <button type="button" (click)="open.set(!open())">Header</button>',
    '            <div class="wrapper"><div><div style="height: 400px">Panel body</div></div></div>',
    '        </div>',
    '    `',
    '})',
    'export default class Prototype {',
    '    protected readonly open = signal(false);',
    '}'
);

/**
 * An avatar whose image (a `data:` PNG of 600px drawn at runtime) loads after its element was inserted: it gets its
 * height without a change to the DOM. Under Material's global styles.
 */
const LOADING_IMAGE = prototype(
    "import { Component, ViewEncapsulation } from '@angular/core';",
    '',
    '@Component({',
    "    selector: 'proto-avatar',",
    '    encapsulation: ViewEncapsulation.None,',
    `    styles: [${JSON.stringify(MATERIAL_GLOBALS)}, 'img { display: block; }'],`,
    '    template: \'<p>Avatar</p><img alt="Avatar" [src]="url" />\'',
    '})',
    'export default class Prototype {',
    '    protected readonly url = picture();',
    '}',
    '',
    'function picture(): string {',
    "    const canvas = document.createElement('canvas');",
    '',
    '    canvas.width = 20;',
    '    canvas.height = 600;',
    "    return canvas.toDataURL('image/png');",
    '}'
);

/** An app shell as high as the viewport, under Material's global styles, whose main area scrolls: it has no height but the stage's. */
const VIEWPORT_SHELL = prototype(
    "import { Component, ViewEncapsulation } from '@angular/core';",
    '',
    '@Component({',
    "    selector: 'proto-shell',",
    '    encapsulation: ViewEncapsulation.None,',
    `    styles: [${JSON.stringify(MATERIAL_GLOBALS)}, '.shell { display: flex; height: 100vh; } main { flex: 1; overflow: auto; }'],`,
    '    template: \'<div class="shell"><nav>Navigation</nav><main>Main content<div style="height: 2000px"></div></main></div>\'',
    '})',
    'export default class Prototype {}'
);

/** One library button, under the fixture's global styles (no `height: 100%`): content far smaller than a screen. */
const ONE_BUTTON = prototype(
    "import { Component } from '@angular/core';",
    "import { ButtonComponent } from 'fixture-lib';",
    '',
    "@Component({ selector: 'proto-one-button', imports: [ButtonComponent], template: '<lib-button>Save</lib-button>' })",
    'export default class Prototype {}'
);

/** A dialog over a fixed backdrop, under the fixture's global styles: nothing of it is in the flow. */
const FIXED_MODAL = prototype(
    "import { Component } from '@angular/core';",
    '',
    '@Component({',
    "    selector: 'proto-modal',",
    '    template: \'<div class="backdrop"><div role="dialog" aria-label="Confirm">Delete the draft?</div></div>\',',
    "    styles: ['.backdrop { position: fixed; inset: 0; display: grid; place-items: center; background: rgb(0 0 0 / 40%); }']",
    '})',
    'export default class Prototype {}'
);

/** Prototype code that tells the view an absurd height of its stage, again and again. */
const FAKE_HEIGHT = prototype(
    "import { Component } from '@angular/core';",
    '',
    "@Component({ selector: 'proto-fake', template: '<p>Fake heights</p>' })",
    'export default class Prototype {',
    '    constructor() {',
    "        setInterval(() => parent.postMessage({ type: 'prism-stage', kind: 'height', height: 1e9 }, '*'), 20);",
    '    }',
    '}'
);

/** Waits until the locator shows, up to a few seconds: the view loads the bundle and mounts it after the host's result. */
async function visible(locator: Locator): Promise<void> {
    await locator.waitFor({ state: 'visible', timeout: 15_000 });
}

/** Waits until `condition` holds, up to a few seconds. */
async function until(condition: () => Promise<boolean>, what: string): Promise<void> {
    for (const started = Date.now(); Date.now() - started < 10_000; await new Promise((resolve) => setTimeout(resolve, 50))) {
        if (await condition()) return;
    }
    throw new Error(`Timed out waiting until ${what}.`);
}

/** The stage's iframe, as the view lays it out. */
function stageFrame(shown: ShownView): Locator {
    return shown.view.locator('iframe[title="Prototype"]');
}

/** The height the view gave the stage's iframe, in CSS px before the scale. */
function stageHeight(shown: ShownView): Promise<number> {
    return stageFrame(shown).evaluate((frame) => parseFloat(getComputedStyle(frame).height));
}

/** Whether the stage is as high as the bottom of an element in it: the stage shows it whole. */
async function shownWhole(shown: ShownView, element: Locator): Promise<boolean> {
    const bottom = await element.evaluate((target) => target.getBoundingClientRect().bottom);

    return (await stageHeight(shown)) >= bottom;
}

/** Does `action` in the forms of {@link FORMS}, then submits "Marks" and returns the log once "mark" is in it. */
async function submitsAfter(shown: ShownView, action: () => Promise<void>): Promise<string> {
    await action();
    await shown.stage.getByRole('button', { name: 'Mark' }).click();
    await visible(shown.stage.getByText(/Submits: .*mark$/));
    return (await shown.stage.locator('.submits').textContent()) ?? '';
}

describe('the view of the prototypes in a host with the CSP of the spec', () => {
    let fixture: FixtureWorkspace;
    let host: HostSim;

    beforeAll(async () => {
        fixture = await createFixtureWorkspace();
        write(
            join(fixture.root, 'src/app/saved-filter.ts'),
            [
                '// Reads the storage while the module loads: on an opaque origin, the real storage throws.',
                "export const SAVED_FILTER = localStorage.getItem('filter') ?? 'all';",
                "sessionStorage.setItem('visited', 'yes');",
                "export const VISITED = sessionStorage.getItem('visited');",
                ''
            ].join('\n')
        );
        host = await openHostSim(fixture.root);
    }, 180_000);

    afterAll(async () => {
        await host?.close();
        fixture?.cleanup();
    });

    describe('a prototype that renders', () => {
        let shown: ShownView;

        beforeAll(async () => {
            shown = await host.render({ title: 'Sign up', source: SIGN_UP });
        }, 60_000);

        it('renders the prototype with library setup and app providers under the spec CSP', async () => {
            await visible(shown.stage.getByText('Fixture'));
            // provideFixtureIcons from the catalog setup: without it, lib-icon throws.
            expect(await shown.stage.locator('lib-icon span').textContent()).toBe('★');
            await visible(shown.view.getByText('Sign up · v1'));
            // The library's icon font is inlined as a data: URL, which the spec's CSP blocks (no font-src) and Claude
            // Desktop's does not: the view does without it. Nothing else may be blocked, no eval in particular.
            expect((await shown.violations()).filter((violation) => !violation.startsWith('font-src data'))).toEqual([]);
            expect(shown.errors).toEqual([]);
        });

        it('submits a form without allow-forms', async () => {
            await shown.stage.getByRole('button', { name: 'Send' }).click();
            await visible(shown.stage.getByText('Submitted'));
            expect(shown.errors).toEqual([]);
        });

        it('outlines and labels a mock', async () => {
            const mock = shown.stage.locator('[data-prism-mock]');

            await visible(mock);
            expect(await mock.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('dashed');
            expect(await mock.evaluate((element) => getComputedStyle(element, '::before').content)).toContain('Mock · ApplicationCardComponent');
        });

        it('shows the hints and the code', async () => {
            const view = shown.result.structuredContent as unknown as PrototypeView;

            expect(view.hints).toHaveLength(1);
            await shown.view.getByRole('button', { name: 'Hints (1)' }).click();
            await visible(shown.view.getByRole('region', { name: 'Hints' }).getByText(/16px/));
            await visible(shown.view.getByRole('region', { name: 'Hints' }).getByText('ApplicationCardComponent'));

            await shown.view.getByRole('button', { name: 'Code' }).click();

            const code = shown.view.getByRole('region', { name: 'Code' });

            await visible(code);
            expect(await code.locator('pre').textContent()).toBe(SIGN_UP);
        });

        it('selects the code to copy by hand when the clipboard is not allowed', async () => {
            const code = shown.view.getByRole('region', { name: 'Code' });

            if (!(await code.isVisible())) await shown.view.getByRole('button', { name: 'Code' }).click();
            await code.getByRole('button', { name: 'Copy' }).click();
            // The host gives the view no clipboard-write: the code is selected instead.
            await visible(code.getByText('Press ⌘C / Ctrl+C'));
            // The selection's text leaves out the last line break of the file.
            expect(await code.locator('pre').evaluate((pre) => (pre.getRootNode() as unknown as { getSelection(): Selection }).getSelection().toString())).toBe(
                SIGN_UP.trimEnd()
            );
        });

        it('switches the stage to the mobile width', async () => {
            await shown.view.getByRole('button', { name: 'Mobile' }).click();
            expect(await stageFrame(shown).evaluate((frame) => frame.getBoundingClientRect().width)).toBe(375);
            // The prototype's media queries see the width: the stage is a document of its own.
            expect(await shown.stage.locator('body').evaluate(() => innerWidth)).toBe(375);
        });

        it('scales a stage wider than the view down to fit it, and sizes it to the prototype', async () => {
            await shown.view.getByRole('button', { name: 'Desktop' }).click();

            const frame = stageFrame(shown);
            const inner = await shown.stage.locator('body').evaluate(() => ({ width: innerWidth, height: document.documentElement.getBoundingClientRect().height }));
            const box = await frame.evaluate((element) => element.getBoundingClientRect());
            const viewWidth = await shown.view.locator('body').evaluate(() => innerWidth);

            expect(inner.width).toBe(1280);
            expect(box.width).toBeLessThanOrEqual(viewWidth);
            expect(box.width).toBeGreaterThan(viewWidth * 0.8);
            // The stage is as high as the prototype, at the same scale.
            expect(box.height).toBeCloseTo((inner.height * box.width) / 1280, 0);
            // The view told the host its size, the stage included.
            expect(shown.sizes.at(-1)?.height).toBeGreaterThan(box.height);
        });

        it('keeps the toolbar in a shadow root, where no styles of the page reach it', async () => {
            const toolbar = shown.view.getByRole('toolbar');

            await visible(toolbar);
            expect(await toolbar.evaluate((element) => element.getRootNode() instanceof ShadowRoot)).toBe(true);
            expect(await shown.view.locator('body').evaluate(() => document.querySelector('[role="toolbar"]'))).toBeNull();
        });

        it('offers no fullscreen when the host has none', async () => {
            await visible(shown.view.getByRole('toolbar'));
            expect(await shown.view.getByRole('button', { name: 'Fullscreen' }).isVisible()).toBe(false);
            expect(await shown.view.getByRole('button', { name: 'Frame' }).isVisible()).toBe(false);
        });
    });

    it('submits a form with Enter in a field', async () => {
        const shown = await host.render({ title: 'Sign up', source: SIGN_UP });

        await visible(shown.stage.getByText('Fixture'));
        await shown.stage.getByRole('textbox').fill('designer@example.com');
        await shown.stage.getByRole('textbox').press('Enter');
        await visible(shown.stage.getByText('Submitted'));
    });

    describe('forms whose own listeners decide about a submit', () => {
        let shown: ShownView;

        beforeEach(async () => {
            shown = await host.render({ title: 'Forms', source: FORMS });
            await visible(shown.stage.getByRole('button', { name: 'Mark' }));
        });

        it('does not submit when the keydown listener of an input cancels Enter', async () => {
            expect(await submitsAfter(shown, () => shown.stage.getByRole('textbox', { name: 'Chip' }).press('Enter'))).toBe('Submits: mark');
            await visible(shown.stage.getByText('Chips: 1,'));
        });

        it('does not submit when the app cancels the click on a submit button', async () => {
            expect(await submitsAfter(shown, () => shown.stage.getByRole('button', { name: 'Not now' }).click())).toBe('Submits: mark');
        });

        it('does not submit for a button of type button', async () => {
            expect(await submitsAfter(shown, () => shown.stage.getByRole('button', { name: 'Just a button' }).click())).toBe('Submits: mark');
            await visible(shown.stage.getByText('clicked: true'));
        });

        it('does not submit for Enter in a textarea', async () => {
            expect(await submitsAfter(shown, () => shown.stage.getByRole('textbox', { name: 'Note' }).press('Enter'))).toBe('Submits: mark');
        });

        it('submits once for Enter in the one field of a form without a submit button', async () => {
            expect(await submitsAfter(shown, () => shown.stage.getByRole('textbox', { name: 'Query' }).press('Enter'))).toBe('Submits: search, mark');
            expect(shown.errors).toEqual([]);
        });
    });

    describe('the height of the stage', () => {
        for (const [styles, globalCss] of [
            ['no global styles', ''],
            ['html, body { height: 100% }, as Angular Material sets it up', 'html, body { height: 100%; }']
        ]) {
            it(`follows content that grows after the mount, with ${styles}`, async () => {
                const shown = await host.render({ title: 'Grows', source: growing(globalCss) });

                await visible(shown.stage.getByRole('button', { name: 'More' }));
                await until(async () => (await shown.view.locator('.stage').getAttribute('data-state')) === 'shown', 'the stage shows');
                await shown.stage.getByRole('button', { name: 'More' }).click();
                await visible(shown.stage.getByText('More content'));
                await until(() => shownWhole(shown, shown.stage.getByText('More content')), 'the stage shows the content whole');
            });
        }

        it('follows content that a transition opens without a change to the DOM, under the global styles of Angular Material', async () => {
            const shown = await host.render({ title: 'Panel', source: EXPANSION_PANEL });

            await visible(shown.stage.getByRole('button', { name: 'Header' }));
            await until(async () => (await shown.view.locator('.stage').getAttribute('data-state')) === 'shown', 'the stage shows');
            await shown.stage.getByRole('button', { name: 'Header' }).click();
            await until(() => shownWhole(shown, shown.stage.getByText('Panel body')), 'the stage shows the opened panel whole');
        });

        it('follows an image that loads after it was inserted, under the global styles of Angular Material', async () => {
            const shown = await host.render({ title: 'Avatar', source: LOADING_IMAGE });

            await visible(shown.stage.getByText('Avatar'));
            await until(async () => (await shown.view.locator('.stage').getAttribute('data-state')) === 'shown', 'the stage shows');
            await until(() => shownWhole(shown, shown.stage.getByRole('img', { name: 'Avatar' })), 'the stage shows the image whole');
            expect(await shown.stage.getByRole('img', { name: 'Avatar' }).evaluate((image) => image.getBoundingClientRect().height)).toBe(600);
        });

        it('gives a prototype as high as the viewport (height: 100vh) the screen height of the width, steadily', async () => {
            const shown = await host.render({ title: 'Shell', source: VIEWPORT_SHELL });

            await visible(shown.stage.getByText('Main content'));
            await until(async () => (await shown.view.locator('.stage').getAttribute('data-state')) === 'shown', 'the stage shows');
            await shown.page.waitForTimeout(500);

            const reports = shown.sizes.length;

            expect(await stageHeight(shown)).toBe(800);
            await shown.page.waitForTimeout(1000);
            expect(await stageHeight(shown)).toBe(800);
            expect(shown.sizes).toHaveLength(reports);
            // The main area scrolls in the stage, as on a screen of that height.
            expect(await shown.stage.locator('main').evaluate((main) => main.scrollHeight > main.clientHeight)).toBe(true);
        });

        it('applies the screen height of each width it is switched to: Desktop 800, Mobile 812, Desktop 800', async () => {
            const shown = await host.render({ title: 'Shell', source: VIEWPORT_SHELL });

            await until(async () => (await stageHeight(shown)) === 800, 'the stage is 800px high at Desktop');
            await shown.view.getByRole('button', { name: 'Mobile' }).click();
            await until(async () => (await stageHeight(shown)) === 812, 'the stage is 812px high at Mobile');
            expect(await shown.stage.locator('body').evaluate(() => innerHeight)).toBe(812);
            await shown.view.getByRole('button', { name: 'Desktop' }).click();
            await until(async () => (await stageHeight(shown)) === 800, 'the stage is 800px high at Desktop again');
        });

        it('keeps a prototype far smaller than a screen at its own height, and shows it so from the start', async () => {
            const shown = await host.render({ title: 'One button', source: ONE_BUTTON });

            await visible(shown.stage.getByRole('button', { name: 'Save' }));
            await until(async () => (await shown.view.locator('.stage').getAttribute('data-state')) === 'shown', 'the stage shows');
            await shown.page.waitForTimeout(500);
            // Its own height (16px of padding around a button) is below the floor.
            expect(await stageHeight(shown)).toBe(150);
            // The view never told the host a size with a stage of the screen height: no flash of 800px (≈ 430px at Desktop's scale).
            expect(Math.max(...shown.sizes.map(({ height }) => height ?? 0))).toBeLessThan(250);
        });

        it('keeps the screen height for a dialog over a fixed backdrop, which has nothing in the flow', async () => {
            const shown = await host.render({ title: 'Modal', source: FIXED_MODAL });

            await visible(shown.stage.getByRole('dialog', { name: 'Confirm' }));
            await until(async () => (await shown.view.locator('.stage').getAttribute('data-state')) === 'shown', 'the stage shows');
            await shown.page.waitForTimeout(500);
            expect(await stageHeight(shown)).toBe(800);
        });

        it('gives a prototype as high as the viewport the height the host has for it in fullscreen', async () => {
            const shown = await host.render(
                { title: 'Shell', source: VIEWPORT_SHELL },
                { hostContext: { availableDisplayModes: ['inline', 'fullscreen'], containerDimensions: { height: 700, width: 720 } } }
            );

            await until(async () => (await stageHeight(shown)) === 800, 'the stage is 800px high inline');
            await shown.view.getByRole('button', { name: 'Fullscreen' }).click();
            await visible(shown.view.getByRole('button', { name: 'Exit fullscreen' }));
            // The stage, scaled to the view's width, fills what the host has below the toolbar.
            await until(async () => {
                const used = await shown.view.locator('body').evaluate(() => {
                    const root = document.querySelector('.prism-view-host')?.shadowRoot;
                    const toolbar = root?.querySelector('.toolbar')?.getBoundingClientRect().height ?? 0;
                    const stage = root?.querySelector('.stage')?.getBoundingClientRect().height ?? 0;

                    return toolbar + stage;
                });

                return Math.abs(used - 700) <= 2;
            }, 'the toolbar and the stage take the 700px of the host');
        });

        it('settles when the content follows the height of the stage (body { min-height: 100vh })', async () => {
            const shown = await host.render({ title: 'Full height', source: growing('body { min-height: 100vh; }') });

            await visible(shown.stage.getByRole('button', { name: 'More' }));
            await shown.page.waitForTimeout(1000);

            const height = await stageHeight(shown);
            const reports = shown.sizes.length;

            await shown.page.waitForTimeout(1000);
            expect(await stageHeight(shown)).toBe(height);
            expect(shown.sizes).toHaveLength(reports);
            expect(height).toBeLessThan(600);
        });

        it('stays within a maximum, whatever height the code in the stage reports', async () => {
            const shown = await host.render({ title: 'Fake heights', source: FAKE_HEIGHT });
            const heights: number[] = [];

            await visible(shown.stage.getByText('Fake heights'));
            for (let sample = 0; sample < 20; sample++) {
                heights.push(await stageHeight(shown));
                await shown.page.waitForTimeout(25);
            }
            expect(Math.max(...heights)).toBeLessThanOrEqual(10_000);
        });
    });

    it('stands in for the storage that an opaque origin denies, before the code of the app runs', async () => {
        const shown = await host.render({ title: 'Saved filter', source: SAVED_FILTER });

        await visible(shown.stage.getByText('Filter: all, visited: yes'));
        expect(shown.errors).toEqual([]);
    });

    it('shows the exception of a prototype that fails to mount', async () => {
        const shown = await host.render({ title: 'Broken', source: THROWS_ON_MOUNT });

        await visible(shown.view.getByRole('alert').getByText(/The prototype broke on purpose\./));
    });

    it('shows the error of a bundle that fails while it runs', async () => {
        const shown = await host.render({ title: 'Broken', source: THROWS_ON_LOAD });

        await visible(shown.view.getByRole('alert').getByText(/The bundle broke while it loaded\./));
    });

    it('shows why the bundle of a prototype cannot be loaded, as the server says it', async () => {
        const rendered = await host.client.callTool({ name: 'render_prototype', arguments: { title: 'Earlier', source: SIGN_UP } });
        const shown = await host.show({ ...rendered, structuredContent: { ...(rendered.structuredContent as Record<string, unknown>), session: '00000000' } });

        await visible(shown.view.getByRole('alert').getByText(/belongs to an earlier run of the server/));
    });

    it('shows the answer of a render that does not compile', async () => {
        const shown = await host.render({ title: 'Typo', source: SIGN_UP.replace('signal(', 'sginal(') });

        expect(shown.result.isError).toBe(true);
        await visible(shown.view.getByRole('alert').getByText(/does not compile/));
    });

    it('follows the theme and the style variables of the host', async () => {
        const shown = await host.render(
            { title: 'Sign up', source: SIGN_UP },
            { hostContext: { theme: 'dark', styles: { variables: { '--color-background-secondary': 'rgb(10, 20, 30)' } as Partial<McpUiStyles> as McpUiStyles } } }
        );
        const toolbar = shown.view.getByRole('toolbar');

        await visible(toolbar);
        expect(await toolbar.evaluate((element) => (element.getRootNode() as ShadowRoot).host.getAttribute('data-theme'))).toBe('dark');
        expect(await toolbar.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(10, 20, 30)');
    });

    it('follows prefers-color-scheme when the host names no theme', async () => {
        const shown = await host.render({ title: 'Sign up', source: SIGN_UP }, { colorScheme: 'dark', hostContext: { theme: undefined } });
        const toolbar = shown.view.getByRole('toolbar');

        await visible(toolbar);
        expect(await toolbar.evaluate((element) => (element.getRootNode() as ShadowRoot).host.getAttribute('data-theme'))).toBe('dark');
    });

    it('asks the host for fullscreen when it has it', async () => {
        const shown = await host.render({ title: 'Sign up', source: SIGN_UP }, { hostContext: { availableDisplayModes: ['inline', 'fullscreen'] } });

        await shown.view.getByRole('button', { name: 'Fullscreen' }).click();
        await visible(shown.view.getByRole('button', { name: 'Exit fullscreen' }));
        expect(shown.displayModes).toEqual(['fullscreen']);
    });
});
