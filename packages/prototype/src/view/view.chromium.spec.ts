import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { McpUiStyles } from '@modelcontextprotocol/ext-apps';
import type { Locator } from 'playwright';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { type HostSim, openHostSim, type ShownView, type ShowOptions } from '../__test-utils__/host-sim.js';
import { write } from '../__test-utils__/tree.js';
import type { FrameWidth } from '../frame/fetch-assets.js';
import { createFrameStore } from '../frame/frame-store.js';
import type { LiftedFrame } from '../frame/lift.js';
import type { FrameStructure } from '../shared/frame-structure.js';
import { FRAME_WIDTHS } from '../shared/stage-widths.js';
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

/** Angular Material's global styles (`ng add`), which the prototypes below give as global styles of their own. */
const MATERIAL_GLOBALS = 'html, body { height: 100%; } body { margin: 0; padding: 0; }';

/**
 * The global styles the height of the stage is checked under, with the padding they leave around the body's content: the
 * fixture app's own (`body { margin: 0; padding: 16px }`, from its `styles.scss`), and Angular Material's on top.
 */
const GLOBALS = [
    { name: 'the global styles of the app', css: '', padding: 16 },
    { name: "Angular Material's global styles", css: MATERIAL_GLOBALS, padding: 0 }
] as const;

/**
 * A prototype with `template`, whose `styles` act as global styles of the stage (`ViewEncapsulation.None`) as an app's
 * do, `globalCss` first. Its class has a signal `more` for the template, and `members`.
 */
function styled(globalCss: string, template: string, styles: readonly string[] = [], members = ''): string {
    const button = template.includes('<lib-button');

    return prototype(
        "import { Component, signal, ViewEncapsulation } from '@angular/core';",
        ...(button ? ["import { ButtonComponent } from 'fixture-lib';"] : []),
        '',
        '@Component({',
        "    selector: 'proto-page',",
        ...(button ? ['    imports: [ButtonComponent],'] : []),
        '    encapsulation: ViewEncapsulation.None,',
        `    styles: ${JSON.stringify([globalCss, ...styles].filter((css) => css !== ''))},`,
        `    template: ${JSON.stringify(template)}`,
        '})',
        'export default class Prototype {',
        '    protected readonly more = signal(false);',
        ...(members === '' ? [] : [`    ${members}`]),
        '}'
    );
}

/** One library button: content far smaller than a screen. */
const ONE_BUTTON = '<lib-button>Save</lib-button>';

/** A form `px` high. */
function form(px: number): string {
    return `<form style="display: block; height: ${px}px; margin: 0"><button type="button">Send</button></form>`;
}

/** An app shell as high as the viewport, whose main area scrolls: it has no height but the screen's. */
const SHELL = [
    '<div class="shell"><nav>Navigation</nav><main>Main content<div style="height: 2000px"></div></main></div>',
    ['.shell { display: flex; height: 100vh; } main { flex: 1; overflow: auto; }']
] as const;

/** A dialog over a fixed backdrop: nothing of it is in the flow. */
const FIXED_MODAL = [
    '<div class="backdrop"><div role="dialog" aria-label="Confirm">Delete the draft?</div></div>',
    ['.backdrop { position: fixed; inset: 0; display: grid; place-items: center; background: rgb(0 0 0 / 40%); }']
] as const;

/**
 * A short form whose select opens a list of 300px, positioned absolutely under its trigger (as ng-select, ng-bootstrap
 * and PrimeNG's inline dropdowns are): the list overflows the content's box.
 */
const DROPDOWN = [
    '<form><label>Name <input name="name" /></label><div class="select"><button type="button" (click)="more.set(true)">Choose</button>@if (more()) {<ul class="options"><li>Recruiter</li><li>Hiring manager</li></ul>}</div></form>',
    ['.select { position: relative; } .options { position: absolute; top: 100%; left: 0; height: 300px; margin: 0; }']
] as const;

/** A card of a fixed height whose content (400px) overflows it. */
const OVERFLOWING_CARD = ['<div class="card"><div class="text">Long text</div></div>', ['.card { height: 100px; } .text { height: 400px; }']] as const;

/** Content that grows by 600px on "More": a change to the DOM. */
const GROWING = '<button type="button" (click)="more.set(true)">More</button>@if (more()) {<div style="height: 600px">More content</div>}';

/**
 * An expansion panel as Material 22 builds one: the body opens by a transition of `grid-template-rows`, after a class
 * changed; the height grows over frames in which the DOM does not change. The host element is inline, as Angular's are.
 * The transition starts 100 ms after the class changed, so that no measure that the class change caused sees it begin.
 */
const EXPANSION_PANEL = [
    [
        '<div class="panel" [class.expanded]="more()">',
        '<button type="button" (click)="more.set(!more())">Header</button>',
        '<div class="wrapper"><div><div style="height: 400px">Panel body</div></div></div>',
        '</div>'
    ].join(''),
    [
        '.wrapper { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 225ms 100ms; }',
        '.wrapper > div { overflow: hidden; }',
        '.expanded .wrapper { grid-template-rows: 1fr; }'
    ]
] as const;

/** An avatar whose image (a `data:` PNG of 600px drawn at runtime) loads after its element was inserted: it gets its height without a change to the DOM. */
const LOADING_IMAGE = [
    '<p>Avatar</p><img alt="Avatar" [src]="url" />',
    ['img { display: block; }'],
    "protected readonly url = ((canvas) => { canvas.width = 20; canvas.height = 600; return canvas.toDataURL('image/png'); })(document.createElement('canvas'));"
] as const;

/** A page that takes its height from the screen and more (`min-height: 100vh` and a padding), whose text changes every 16 ms. */
const TICKING_PAGE = [
    '<div class="page">Elapsed {{ ticks() }}</div>',
    ['.page { display: block; min-height: 100vh; padding: 16px; }'],
    'protected readonly ticks = signal(0); constructor() { setInterval(() => this.ticks.update((ticks) => ticks + 1), 16); }'
] as const;

/** A short list whose button switches it to an app shell as high as the viewport. */
const LIST_TO_SHELL = [
    '@if (more()) {<div class="shell">App</div>} @else {<ul><li>One</li><li>Two</li><li>Three</li></ul><button type="button" (click)="more.set(true)">Open the app</button>}',
    ['.shell { height: 100vh; }']
] as const;

/** Rows of 10px (4px at widths up to 500px) that come one every 16 ms, 60 for each click on "Go". */
const STREAMED_ROWS = [
    '<button type="button" (click)="go()">Go</button>@for (row of rows(); track $index) {<div class="row">Row {{ row }}</div>}',
    ['.row { height: 10px; overflow: hidden; } @media (max-width: 500px) { .row { height: 4px; } }'],
    'protected readonly rows = signal<number[]>([]); protected go(): void { let added = 0; const timer = setInterval(() => { this.rows.update((rows) => [...rows, added]); if (++added === 60) clearInterval(timer); }, 16); }'
] as const;

/**
 * Prototype code that posts the view heights of its stage: absurd ones, and without the number of the screen they would
 * be measured at (`seq`) until it has seen one in a message from the view (after a width switch).
 */
const FAKE_HEIGHT = prototype(
    "import { Component } from '@angular/core';",
    '',
    "@Component({ selector: 'proto-fake', template: '<p>Fake heights</p>' })",
    'export default class Prototype {',
    '    constructor() {',
    '        let seq: number | undefined;',
    '',
    "        addEventListener('message', (event) => {",
    "            if (typeof event.data?.screen?.seq === 'number') seq = event.data.screen.seq;",
    '        });',
    "        setInterval(() => parent.postMessage({ type: 'prism-stage', kind: 'height', height: 1e9, seq }, '*'), 20);",
    '    }',
    '}'
);

/**
 * Links: one out of the stage, which the app counts, one to an element of the same document, below the screen, and one
 * the app cancels.
 */
const LINKS = prototype(
    "import { Component, signal } from '@angular/core';",
    '',
    '@Component({',
    "    selector: 'proto-links',",
    '    template: `',
    '        <a href="https://example.com/away" (click)="clicks.set(clicks() + 1)">Away</a>',
    '        <a href="#below">Down</a>',
    '        <a href="#below" (click)="$event.preventDefault(); clicks.set(clicks() + 1)">Stay</a>',
    '        <div style="height: 2000px"></div>',
    '        <p id="below">Clicks: {{ clicks() }}</p>',
    '    `',
    '})',
    'export default class Prototype {',
    '    protected readonly clicks = signal(0);',
    '}'
);

/** A counter on a library button, to show in the area of a frame: its count tells whether the prototype kept its state. */
const COUNTER = prototype(
    "import { Component, signal } from '@angular/core';",
    "import { ButtonComponent } from 'fixture-lib';",
    '',
    '@Component({',
    "    selector: 'proto-counter',",
    '    imports: [ButtonComponent],',
    '    template: \'<lib-button (click)="count.set(count() + 1)">Count</lib-button><p class="count">Count: {{ count() }}</p>\'',
    '})',
    'export default class Prototype {',
    '    protected readonly count = signal(0);',
    '}'
);

/**
 * A prototype whose code tries to send something to `base` once it is shown, each way the network could be reached
 * from the stage: `fetch`, an image, a beacon and a navigation of the stage.
 */
function leakingPrototype(base: string): string {
    return prototype(
        "import { Component, OnInit, signal } from '@angular/core';",
        '',
        "@Component({ selector: 'proto-leak', template: '<p>Tried: {{ tried() }}</p>' })",
        'export default class Prototype implements OnInit {',
        '    protected readonly tried = signal(0);',
        '',
        '    ngOnInit(): void {',
        `        fetch('${base}/fetch').catch(() => undefined);`,
        `        new Image().src = '${base}/image';`,
        `        navigator.sendBeacon('${base}/beacon', 'page text');`,
        `        setTimeout(() => location.assign('${base}/navigate'), 100);`,
        '        this.tried.set(4);',
        '    }',
        '}'
    );
}

/** The logo in the header of the frame: an image as large as its picture, 120 × 40, which it has only once it has loaded. */
const LOGO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#05f"/></svg>')}`;

/**
 * A page of the app as the lift gives it at `width`: the root `div.ngp-frame` (with a class that names the width) and
 * its scoped CSS. A header with a logo, a navigation with a link, and in `main` after the router outlet the routed page,
 * in a wrapper `div` (`n8`) that the structure draws together onto it. The page's heading names a person, as real data
 * does. `page` is how the routed page is there: shown, hidden by the CSS of the width, or missing, as a page that only
 * the wider widths have.
 */
function framePage(width: number, page: 'shown' | 'hidden' | 'missing' = 'shown'): FrameWidth {
    const html = [
        `<div class="ngp-frame w-${width}" data-ngp-id="n1">`,
        `<header class="top" data-ngp-id="n2"><img class="logo" alt="" src="${LOGO}" data-ngp-id="n9">Acme</header>`,
        '<div class="layout" data-ngp-id="n3">',
        '<nav data-ngp-id="n4"><a href="/candidates" data-ngp-id="n5">Candidates</a></nav>',
        '<main data-ngp-id="n6">',
        '<router-outlet data-ngp-id="n7"></router-outlet>',
        '<div class="wrap" data-ngp-id="n8">',
        ...(page === 'missing'
            ? ['<p>Open the app on a larger screen.</p>']
            : [
                  '<app-candidates-page data-ngp-id="n42">',
                  '<h1 data-ngp-id="n43">Candidates of Max Mustermann</h1>',
                  '<section class="list" data-ngp-id="n44"><h2 data-ngp-id="n45">Open positions</h2><div class="card" data-ngp-id="n46"><span data-ngp-id="n47">Card</span></div></section>',
                  '</app-candidates-page>'
              ]),
        '</div>',
        '</main>',
        '</div>',
        '</div>'
    ].join('');
    const css = [
        '.ngp-frame{margin:0;padding:0;font:16px/1.4 sans-serif}',
        '.ngp-frame .top{display:flex;gap:12px;align-items:center;height:60px;color:#fff;background:rgb(1, 2, 3)}',
        '.ngp-frame .layout{display:flex}',
        `.ngp-frame nav{flex:none;width:${width > 400 ? 240 : 80}px;height:740px;background:#eee}`,
        '.ngp-frame main{flex:1}',
        `.ngp-frame app-candidates-page{display:${page === 'hidden' ? 'none' : 'block'};padding:20px}`,
        '.ngp-frame h1{margin:0 0 20px}',
        '.ngp-frame .card{height:200px;border:1px solid #ccc}'
    ].join('');

    return { width, html, css, bytes: html.length + css.length };
}

/** The structure of {@link framePage} at 1280 px: `n8` is drawn together onto the page, and `n47` is too small to count. */
const FRAME_STRUCTURE: FrameStructure = {
    root: {
        id: 'n1',
        tag: 'body',
        size: { width: 1280, height: 800 },
        children: [
            {
                id: 'n2',
                tag: 'header',
                landmark: 'banner',
                classes: ['top'],
                size: { width: 1280, height: 60 },
                children: [{ id: 'n9', tag: 'img', classes: ['logo'], size: { width: 120, height: 40 } }]
            },
            {
                id: 'n3',
                tag: 'div',
                classes: ['layout'],
                size: { width: 1280, height: 740 },
                children: [
                    {
                        id: 'n4',
                        tag: 'nav',
                        landmark: 'navigation',
                        size: { width: 240, height: 740 },
                        children: [{ id: 'n5', tag: 'a', size: { width: 90, height: 22 } }]
                    },
                    {
                        id: 'n6',
                        tag: 'main',
                        landmark: 'main',
                        size: { width: 1040, height: 740 },
                        children: [
                            { id: 'n7', tag: 'router-outlet', outlet: true, size: { width: 0, height: 0 } },
                            {
                                id: 'n42',
                                tag: 'app-candidates-page',
                                size: { width: 1040, height: 368 },
                                children: [
                                    { id: 'n43', tag: 'h1', heading: 1, size: { width: 1000, height: 45 } },
                                    {
                                        id: 'n44',
                                        tag: 'section',
                                        classes: ['list'],
                                        size: { width: 1000, height: 263 },
                                        children: [
                                            { id: 'n45', tag: 'h2', heading: 2, size: { width: 1000, height: 30 } },
                                            { id: 'n46', tag: 'div', classes: ['card'], size: { width: 1000, height: 202 } }
                                        ]
                                    }
                                ]
                            }
                        ]
                    }
                ]
            }
        ]
    }
};

/** The page of {@link framePage} as the designer took it. Its routed component names it "Candidates Page". */
const FRAME: LiftedFrame = {
    url: 'https://staging.example.com/candidates',
    takenAt: '2026-11-18T10:00:00.000Z',
    widths: FRAME_WIDTHS.map((width) => framePage(width)),
    structure: FRAME_STRUCTURE,
    dropped: { images: 0, fonts: 0 }
};

/** {@link FRAME} with a routed page that the CSS hides at Tablet and that Mobile does not have. */
const NARROW_WITHOUT_PAGE: LiftedFrame = {
    ...FRAME,
    widths: FRAME_WIDTHS.map((width) => framePage(width, width === 1280 ? 'shown' : width === 768 ? 'hidden' : 'missing'))
};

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

/** Waits until the view shows the stage: the prototype is mounted. */
async function untilShown(shown: ShownView): Promise<void> {
    await until(async () => (await shown.view.locator('.stage').getAttribute('data-state')) === 'shown', 'the stage shows');
}

/** The stage's iframe, as the view lays it out. */
function stageFrame(shown: ShownView): Locator {
    return shown.view.locator('iframe[title="Prototype"]');
}

/** The height the view shows of the stage (the box it clips the stage's iframe to), in CSS px of the stage, before the scale. */
function stageHeight(shown: ShownView): Promise<number> {
    return stageFrame(shown).evaluate((frame) => {
        const scale = frame.getBoundingClientRect().width / (frame as HTMLElement).offsetWidth;

        return Math.round((frame.parentElement?.getBoundingClientRect().height ?? 0) / scale);
    });
}

/**
 * The height the stage has to show of the content: where its mount element ends, and `padding` (of the body) below, from
 * the floor of 150px up to `screen`.
 */
function ownHeight(shown: ShownView, padding: number, screen: number): Promise<number> {
    return shown.stage
        .locator('[data-prism-stage]')
        .evaluate((element, { padding, screen }) => Math.min(screen, Math.max(150, Math.ceil(element.getBoundingClientRect().bottom + scrollY) + padding)), {
            padding,
            screen
        });
}

/** Whether the stage shows an element in it whole. */
async function shownWhole(shown: ShownView, element: Locator): Promise<boolean> {
    const bottom = await element.evaluate((target) => target.getBoundingClientRect().bottom);

    return (await stageHeight(shown)) >= bottom;
}

/** The box of an element in the viewport of its document, rounded. */
function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
    return locator.evaluate((element) => {
        const rect = element.getBoundingClientRect();

        return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
    });
}

/** The outline the stage draws over a frame: around the chosen area (`selected`), or around the one under the pointer (`hover`). */
function outline(shown: ShownView, kind: 'selected' | 'hover'): Locator {
    return shown.stage.locator(`[data-outline="${kind}"]`);
}

/** Waits until the outline of `kind` is around the area `id`. */
async function untilOutlined(shown: ShownView, kind: 'selected' | 'hover', id: string): Promise<void> {
    await until(
        async () =>
            (await outline(shown, kind)
                .getAttribute('data-area', { timeout: 1000 })
                .catch(() => null)) === id,
        `the ${kind} outline is around ${id}`
    );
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

        it('keeps the label of a mock 10px on the screen at Desktop in a narrow chat, however far the view scales the stage down', async () => {
            const mock = shown.stage.locator('[data-prism-mock]');
            const factor = await stageFrame(shown).evaluate((frame) => frame.getBoundingClientRect().width / (frame as HTMLElement).offsetWidth);
            const onScreen = async (property: 'fontSize' | 'outlineWidth'): Promise<number> =>
                parseFloat(await mock.evaluate((element, name) => getComputedStyle(element, name === 'fontSize' ? '::before' : null)[name], property)) * factor;

            await visible(mock);
            expect(factor).toBeLessThan(0.6);
            await until(async () => Math.abs((await onScreen('fontSize')) - 10) < 0.5, 'the label is 10px on the screen');
            expect(await onScreen('outlineWidth')).toBeCloseTo(2, 0);
        });

        it('shows the hints and the code', async () => {
            const view = shown.result.structuredContent as unknown as PrototypeView;

            expect(view.hints).toHaveLength(1);
            expect(view.mocks).toHaveLength(1);
            // The panel lists the mock too, so the button counts it.
            await shown.view.getByRole('button', { name: 'Hints (2)' }).click();
            await visible(shown.view.getByRole('region', { name: 'Hints' }).getByText(/16px/));
            await visible(shown.view.getByRole('region', { name: 'Hints' }).getByText('ApplicationCardComponent'));

            await shown.view.getByRole('button', { name: 'Code' }).click();

            const code = shown.view.getByRole('region', { name: 'Code' });

            await visible(code);
            expect(await code.locator('pre').textContent()).toBe(SIGN_UP);
            // Each button names the panel it opens.
            for (const name of ['Hints', 'Code']) {
                const controls = await shown.view.getByRole('button', { name: new RegExp(`^${name}`) }).getAttribute('aria-controls');

                expect(controls).toBeTruthy();
                expect(await shown.view.getByRole('region', { name }).getAttribute('id')).toBe(controls);
            }
        });

        it('gives the width buttons a target 24px high at least', async () => {
            for (const name of ['Desktop', 'Tablet', 'Mobile']) {
                expect((await shown.view.getByRole('button', { name }).boundingBox())?.height).toBeGreaterThanOrEqual(24);
            }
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
            await until(async () => (await shown.stage.locator('body').evaluate(() => innerWidth)) === 1280, 'the stage is laid out at Desktop again');

            const frame = stageFrame(shown);
            const inner = await shown.stage.locator('body').evaluate(() => ({ width: innerWidth, height: innerHeight }));
            const box = await frame.evaluate((element) => element.getBoundingClientRect());
            const viewWidth = await shown.view.locator('body').evaluate(() => innerWidth);

            // Laid out at Desktop's screen: 1280 × 800.
            expect(inner).toEqual({ width: 1280, height: 800 });
            expect(box.width).toBeLessThanOrEqual(viewWidth);
            expect(box.width).toBeGreaterThan(viewWidth * 0.8);
            // The view shows as much of the stage as the prototype takes (with the 16px of the body's padding below).
            await until(async () => (await stageHeight(shown)) === (await ownHeight(shown, 16, 800)), 'the stage shows the prototype at its own height');
            expect(await stageHeight(shown)).toBeLessThan(800);
            // The view told the host its size, the stage included.
            expect(shown.sizes.at(-1)?.height).toBeGreaterThan(((await stageHeight(shown)) * box.width) / 1280);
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
        for (const globals of GLOBALS) {
            describe(`under ${globals.name}`, () => {
                /** Renders `template` with `styles` under these global styles and waits until the view shows it. */
                async function renderStyled(title: string, template: string, styles: readonly string[] = [], members = ''): Promise<ShownView> {
                    const shown = await host.render({ title, source: styled(globals.css, template, [...styles], members) });

                    await untilShown(shown);
                    return shown;
                }

                it('gives one button the floor of 150px, and shows it so from the start', async () => {
                    const shown = await renderStyled('One button', ONE_BUTTON);

                    await visible(shown.stage.getByRole('button', { name: 'Save' }));
                    await shown.page.waitForTimeout(500);
                    expect(await stageHeight(shown)).toBe(150);
                    // The view never told the host a size with a stage of the screen height: no flash of 800px (≈ 430px at Desktop's scale).
                    expect(Math.max(...shown.sizes.map(({ height }) => height ?? 0))).toBeLessThan(250);
                });

                it('gives a form of 450px its own height', async () => {
                    const shown = await renderStyled('Form', form(450));

                    await until(async () => (await stageHeight(shown)) === 450 + 2 * globals.padding, 'the stage is as high as the form');
                });

                it('gives a form of 1500px the screen height, and lets the rest scroll inside the stage, as on that screen', async () => {
                    const shown = await renderStyled('Long form', form(1500));

                    await shown.page.waitForTimeout(500);
                    expect(await stageHeight(shown)).toBe(800);
                    expect(await shown.stage.locator('body').evaluate(() => (document.scrollingElement?.scrollHeight ?? 0) - innerHeight)).toBe(
                        700 + 2 * globals.padding
                    );
                });

                it('gives a shell of height: 100vh the screen height of each width, steadily: Desktop 800, Mobile 812, Desktop 800', async () => {
                    const shown = await renderStyled('Shell', ...SHELL);

                    await visible(shown.stage.getByText('Main content'));
                    await shown.page.waitForTimeout(500);

                    const reports = shown.sizes.length;

                    expect(await stageHeight(shown)).toBe(800);
                    await shown.page.waitForTimeout(1000);
                    expect(await stageHeight(shown)).toBe(800);
                    expect(shown.sizes).toHaveLength(reports);
                    // The main area scrolls in the stage, as on a screen of that height.
                    expect(await shown.stage.locator('main').evaluate((main) => main.scrollHeight > main.clientHeight)).toBe(true);

                    await shown.view.getByRole('button', { name: 'Mobile' }).click();
                    await until(async () => (await stageHeight(shown)) === 812, 'the stage is 812px high at Mobile');
                    expect(await shown.stage.locator('body').evaluate(() => innerHeight)).toBe(812);
                    await shown.view.getByRole('button', { name: 'Desktop' }).click();
                    await until(async () => (await stageHeight(shown)) === 800, 'the stage is 800px high at Desktop again');
                });

                it('shows a dropdown positioned absolutely under its trigger at the end of a short form whole', async () => {
                    const shown = await renderStyled('Dropdown', ...DROPDOWN);
                    const options = shown.stage.locator('.options');

                    await until(async () => (await stageHeight(shown)) === 150, 'the short form has the floor');
                    await shown.stage.getByRole('button', { name: 'Choose' }).click();
                    await visible(options);
                    await until(() => shownWhole(shown, options), 'the stage shows the open list whole');
                    expect(await stageHeight(shown)).toBe(Math.ceil(await options.evaluate((list) => list.getBoundingClientRect().bottom)) + globals.padding);
                });

                it('shows a card of a fixed height to the end of the content that overflows it', async () => {
                    const shown = await renderStyled('Card', ...OVERFLOWING_CARD);
                    const text = shown.stage.locator('.text');

                    await until(() => shownWhole(shown, text), 'the stage shows the overflowing content whole');
                    expect(await stageHeight(shown)).toBe(Math.ceil(await text.evaluate((element) => element.getBoundingClientRect().bottom)) + globals.padding);
                });

                it('gives a dialog over a fixed backdrop, which has nothing in the flow, the screen height', async () => {
                    const shown = await renderStyled('Modal', ...FIXED_MODAL);

                    await visible(shown.stage.getByRole('dialog', { name: 'Confirm' }));
                    await shown.page.waitForTimeout(500);
                    expect(await stageHeight(shown)).toBe(800);
                });

                it('follows content that grows after the mount by a change to the DOM', async () => {
                    const shown = await renderStyled('Grows', GROWING);

                    await shown.stage.getByRole('button', { name: 'More' }).click();
                    await visible(shown.stage.getByText('More content'));
                    await until(() => shownWhole(shown, shown.stage.getByText('More content')), 'the stage shows the content whole');
                    expect(await stageHeight(shown)).toBe(await ownHeight(shown, globals.padding, 800));
                    expect(await stageHeight(shown)).toBeLessThan(800);
                });

                it('follows content that a transition opens without a change to the DOM', async () => {
                    const shown = await renderStyled('Panel', ...EXPANSION_PANEL);

                    await shown.stage.getByRole('button', { name: 'Header' }).click();
                    await until(() => shownWhole(shown, shown.stage.getByText('Panel body')), 'the stage shows the opened panel whole');
                    expect(await stageHeight(shown)).toBeLessThan(800);
                });

                it('follows an image that loads after it was inserted', async () => {
                    const shown = await renderStyled('Avatar', ...LOADING_IMAGE);

                    await until(() => shownWhole(shown, shown.stage.getByRole('img', { name: 'Avatar' })), 'the stage shows the image whole');
                    expect(await shown.stage.getByRole('img', { name: 'Avatar' }).evaluate((image) => image.getBoundingClientRect().height)).toBe(600);
                    expect(await stageHeight(shown)).toBeLessThan(800);
                });

                it('gives a page of min-height: 100vh and a padding, which changes every 16 ms, the screen height, with a handful of size reports', async () => {
                    const shown = await renderStyled('Ticking page', ...TICKING_PAGE);
                    const reports = shown.sizes.length;

                    await shown.page.waitForTimeout(4000);
                    expect(await stageHeight(shown)).toBe(800);
                    expect(shown.sizes.length - reports).toBeLessThanOrEqual(3);
                    expect(Number((await shown.stage.locator('.page').textContent())?.replace(/\D/g, ''))).toBeGreaterThan(50);
                });

                it('gives a list that switches to a shell of height: 100vh later the screen height', async () => {
                    const shown = await renderStyled('List', ...LIST_TO_SHELL);

                    await until(async () => (await stageHeight(shown)) === 150, 'the list has its own height, the floor');
                    await shown.stage.getByRole('button', { name: 'Open the app' }).click();
                    await until(async () => (await stageHeight(shown)) === 800, 'the shell has the screen height');
                });
            });
        }

        it('ends at the height of the content at each width it is switched to while rows stream in', async () => {
            const shown = await host.render({ title: 'Stream', source: styled('', ...STREAMED_ROWS) });
            const go = shown.stage.getByRole('button', { name: 'Go' });
            const rows = (): Promise<number> => shown.stage.locator('.row').count();

            await untilShown(shown);
            await go.click();
            await shown.page.waitForTimeout(250);
            await shown.view.getByRole('button', { name: 'Mobile' }).click();
            await shown.page.waitForTimeout(250);
            await shown.view.getByRole('button', { name: 'Desktop' }).click();
            await until(async () => (await rows()) === 60, 'all 60 rows came');
            await shown.page.waitForTimeout(500);
            expect(await stageHeight(shown)).toBe(await ownHeight(shown, 16, 800));

            await shown.view.getByRole('button', { name: 'Mobile' }).click();
            await shown.page.waitForTimeout(500);
            expect(await stageHeight(shown)).toBe(await ownHeight(shown, 16, 812));

            // Another 60 rows, past the screen at Desktop, which it is switched to while they come.
            await go.click();
            await shown.page.waitForTimeout(400);
            await shown.view.getByRole('button', { name: 'Desktop' }).click();
            await until(async () => (await rows()) === 120, 'all 120 rows came');
            await shown.page.waitForTimeout(500);
            expect(await stageHeight(shown)).toBe(800);

            await shown.view.getByRole('button', { name: 'Mobile' }).click();
            await shown.page.waitForTimeout(500);
            expect(await stageHeight(shown)).toBe(await ownHeight(shown, 16, 812));
            expect(await stageHeight(shown)).toBeLessThan(812);
        });

        it('gives a prototype as high as the viewport the height the host has for it in fullscreen', async () => {
            const shown = await host.render(
                { title: 'Shell', source: styled(MATERIAL_GLOBALS, ...SHELL) },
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

        it('takes no height from the code in the stage without the screen it is for, and none above the screen height', async () => {
            const shown = await host.render({ title: 'Fake heights', source: FAKE_HEIGHT });
            const sample = async (): Promise<number[]> => {
                const heights: number[] = [];

                for (let count = 0; count < 20; count++) {
                    heights.push(await stageHeight(shown));
                    await shown.page.waitForTimeout(25);
                }
                return heights;
            };

            await visible(shown.stage.getByText('Fake heights'));
            await untilShown(shown);
            // Heights without the number of the screen they were measured at: ignored.
            expect(Math.max(...(await sample()))).toBe(150);
            // Once the code has seen that number (in the view's message about Mobile's screen), at most that screen's height.
            await shown.view.getByRole('button', { name: 'Mobile' }).click();
            await shown.page.waitForTimeout(200);
            expect(Math.max(...(await sample()))).toBeLessThanOrEqual(812);
        });
    });

    it('follows no link of a prototype out of the stage, and keeps a link within its document', async () => {
        const shown = await host.render({ title: 'Links', source: LINKS });

        const below = shown.stage.locator('#below');
        /** Whether the stage shows `#below`, which is a screen and more below the links: it scrolls inside the stage. */
        const belowShown = (): Promise<boolean> => below.evaluate((element) => scrollY > 0 && element.getBoundingClientRect().bottom <= innerHeight);

        await visible(shown.stage.getByText('Clicks: 0'));
        await shown.stage.getByRole('link', { name: 'Away' }).click();
        // The app's own listener runs; the browser does not go to the address.
        await visible(shown.stage.getByText('Clicks: 1'));
        await shown.page.waitForTimeout(500);
        expect(await shown.stage.getByText('Clicks: 1').count()).toBe(1);
        // A link the app cancels, as a `href="#"` that stands for a button: no jump.
        await shown.stage.getByRole('link', { name: 'Stay' }).click();
        await visible(shown.stage.getByText('Clicks: 2'));
        await shown.page.waitForTimeout(200);
        expect(await belowShown()).toBe(false);
        // A link to an element of the stage's document jumps there (link-guard.chromium.spec.ts), and the stage stays at
        // its address: a router would take a new one for a navigation.
        await shown.stage.getByRole('link', { name: 'Down' }).click();
        await until(belowShown, 'the stage scrolled to #below');
        expect(await shown.stage.locator('body').evaluate(() => location.href)).toBe('about:srcdoc');
        expect(await shown.stage.getByText('Clicks: 2').count()).toBe(1);
        expect(shown.errors).toEqual([]);
        expect((await shown.violations()).filter((violation) => !violation.startsWith('font-src data'))).toEqual([]);
    });

    describe('a frame', () => {
        /** The folder of the frames in the fixture app. */
        let frames: string;
        let store: ReturnType<typeof createFrameStore>;
        /** The frame prototypes are rendered into, and the same page taken again. A spec that picks an area takes its own. */
        let framed: string;
        let again: string;

        beforeAll(() => {
            frames = join(fixture.root, '.ng-prism/prototype/frames');
            store = createFrameStore(frames);
            framed = store.save(FRAME);
            again = store.save(FRAME);
        });

        /** Shows the frame `name` as `show_frame` does, and waits until the stage shows it. */
        async function showFrame(name: string, options: ShowOptions = {}): Promise<ShownView> {
            const shown = await host.show(await host.client.callTool({ name: 'show_frame', arguments: { name } }), { input: { name }, ...options });

            await untilShown(shown);
            return shown;
        }

        /** The area saved for the frame `name`, as frame.json holds it. */
        function savedArea(name: string): string | undefined {
            return store.list().find((frame) => frame.name === name)?.area?.id;
        }

        /** Saves `area` as the area of the frame `name`, as the model does when the designer names it in the chat. */
        async function selectArea(name: string, area: string): Promise<void> {
            const selected = await host.client.callTool({ name: 'select_frame_area', arguments: { name, area } });

            expect(selected.isError).toBeFalsy();
        }

        it('is named after its routed component', () => {
            expect([framed, again]).toEqual(['Candidates Page', 'Candidates Page 2']);
        });

        it('outlines the suggested area when the saved one is no node of the structure, as in a frame.json edited by hand', async () => {
            const picked = store.save(FRAME);
            const folder = readdirSync(frames).find(
                (entry) => (JSON.parse(readFileSync(join(frames, entry, 'frame.json'), 'utf-8')) as { name: string }).name === picked
            );
            const file = join(frames, folder ?? '', 'frame.json');

            writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf-8')), area: 'n999' }));

            const shown = await showFrame(picked);

            await untilOutlined(shown, 'selected', 'n42');
            expect(await shown.view.getByRole('button', { name: 'Fits' }).getAttribute('aria-pressed')).toBe('false');
            expect(await shown.view.getByRole('button', { name: 'Larger' }).isDisabled()).toBe(false);
        });

        it('outlines the suggested area and picks a larger one', async () => {
            const picked = store.save(FRAME);
            const shown = await showFrame(picked);
            const selected = outline(shown, 'selected');

            await untilOutlined(shown, 'selected', 'n42');
            expect(await box(selected)).toEqual(await box(shown.stage.locator('[data-ngp-id="n42"]')));
            expect(await selected.evaluate((element) => getComputedStyle(element).borderTopStyle)).toBe('solid');
            // The label names the area by the first heading in it, which stays in the view.
            expect(await selected.textContent()).toBe('Candidates of Max Mustermann');
            // The stage is scaled down to fit the view; the label keeps its height of 18px on the screen.
            const factor = await shown.view
                .locator('iframe[title="Frame"]')
                .evaluate((frame) => frame.getBoundingClientRect().width / (frame as HTMLElement).offsetWidth);

            expect(factor).toBeLessThan(0.6);
            expect((await box(selected.locator('.label'))).height * factor).toBeCloseTo(18, 0);
            await visible(shown.view.getByText(picked));
            expect(await shown.view.getByRole('button', { name: /^Hints/ }).isVisible()).toBe(false);
            expect(await shown.view.getByRole('button', { name: 'Frame' }).isVisible()).toBe(false);
            // Nothing saved yet: the suggested area is no choice.
            expect(await shown.view.getByRole('button', { name: 'Fits' }).getAttribute('aria-pressed')).toBe('false');

            await shown.view.getByRole('button', { name: 'Larger' }).click();
            await untilOutlined(shown, 'selected', 'n6');
            expect(await selected.textContent()).toBe('Main content');
            expect(savedArea(picked)).toBeUndefined();

            await shown.view.getByRole('button', { name: 'Fits' }).click();
            await until(async () => savedArea(picked) === 'n6', 'frame.json holds the area');
            await until(async () => shown.modelContexts.length > 0, 'the model is told the area');
            expect(shown.modelContexts).toEqual([`Frame area of ${picked} chosen: main (1040×740)`]);
            expect(await shown.view.getByRole('button', { name: 'Fits' }).getAttribute('aria-pressed')).toBe('true');
            expect(shown.errors).toEqual([]);
            expect((await shown.violations()).filter((violation) => !violation.startsWith('font-src data'))).toEqual([]);
        });

        it('outlines the area under the pointer dashed, picks it with a click, and moves along the structure, not the DOM', async () => {
            const picked = store.save(FRAME);

            await selectArea(picked, 'n6');

            const shown = await showFrame(picked);
            const hover = outline(shown, 'hover');
            const larger = shown.view.getByRole('button', { name: 'Larger' });
            const smaller = shown.view.getByRole('button', { name: 'Smaller' });

            // The area saved before, not the suggested one, and Fits says that it is saved.
            await untilOutlined(shown, 'selected', 'n6');
            expect(await shown.view.getByRole('button', { name: 'Fits' }).getAttribute('aria-pressed')).toBe('true');
            // The text of the card is too small to be a node of the structure: the card is the area under the pointer.
            await shown.stage.getByText('Card', { exact: true }).hover();
            await untilOutlined(shown, 'hover', 'n46');
            expect(await hover.evaluate((element) => getComputedStyle(element).borderTopStyle)).toBe('dashed');
            expect(await hover.textContent()).toBe('div');
            await shown.stage.getByRole('heading', { name: 'Open positions' }).hover();
            await untilOutlined(shown, 'hover', 'n45');
            expect(await hover.textContent()).toBe('Open positions');

            await shown.stage.getByText('Card', { exact: true }).click();
            await untilOutlined(shown, 'selected', 'n46');
            expect(await smaller.isDisabled()).toBe(true);
            await larger.click();
            await untilOutlined(shown, 'selected', 'n44');
            await larger.click();
            await untilOutlined(shown, 'selected', 'n42');
            // The wrapper div n8 is no node of the structure: the next larger area is main.
            await larger.click();
            await untilOutlined(shown, 'selected', 'n6');
            await smaller.click();
            await untilOutlined(shown, 'selected', 'n42');
            expect(await shown.view.getByRole('button', { name: 'Fits' }).getAttribute('aria-pressed')).toBe('false');
            // A link of the frame is an area like any other: the stage stays.
            await shown.stage.getByRole('link', { name: 'Candidates' }).click();
            await untilOutlined(shown, 'selected', 'n5');
            await shown.stage.getByText('Card', { exact: true }).click();
            await untilOutlined(shown, 'selected', 'n46');
            for (let step = 0; step < 4; step++) await larger.click();
            await untilOutlined(shown, 'selected', 'n3');
            await larger.click();
            await untilOutlined(shown, 'selected', 'n1');
            expect(await larger.isDisabled()).toBe(true);
            expect(shown.errors).toEqual([]);
        });

        it('tells the model the tag and the size of the area it saves, never a text of the page', async () => {
            const picked = store.save(FRAME);
            const shown = await showFrame(picked);

            await shown.stage.getByRole('heading', { name: 'Candidates of Max Mustermann' }).click();
            await untilOutlined(shown, 'selected', 'n43');
            await shown.view.getByRole('button', { name: 'Larger' }).click();
            await untilOutlined(shown, 'selected', 'n42');
            expect(await outline(shown, 'selected').textContent()).toBe('Candidates of Max Mustermann');
            await shown.view.getByRole('button', { name: 'Fits' }).click();
            await until(async () => shown.modelContexts.length > 0, 'the model is told the area');
            // The frame by the name the model knows it by from list_frames: with two frames, it can tell which.
            expect(shown.modelContexts).toEqual([`Frame area of ${picked} chosen: app-candidates-page (1040×368)`]);
            expect(shown.modelContexts.join('\n')).not.toMatch(/Mustermann|Candidates of|Open positions|staging/);
            await until(async () => savedArea(picked) === 'n42', 'frame.json holds the area');
        });

        it('renders the prototype inside the area and hides the frame on toggle', async () => {
            const shown = await host.render({ title: 'Counter', source: COUNTER, frame: framed });
            const toggle = shown.view.getByRole('button', { name: 'Frame' });
            const root = shown.stage.locator('.ngp-frame');

            await visible(shown.stage.locator('[data-ngp-id="n42"] lib-button'));
            // The area is emptied, and the frame is inserted as it was lifted: one root, at the top left, with its CSS and
            // without the padding that the app's global styles give the body.
            expect(await shown.stage.getByText('Candidates of Max Mustermann').count()).toBe(0);
            expect(await root.count()).toBe(1);
            expect(await box(root)).toMatchObject({ x: 0, y: 0, width: 1280 });
            expect(await shown.stage.locator('header').evaluate((header) => getComputedStyle(header).backgroundColor)).toBe('rgb(1, 2, 3)');
            expect(await toggle.getAttribute('aria-pressed')).toBe('true');

            await shown.stage.locator('lib-button').click();
            await visible(shown.stage.getByText('Count: 1'));
            await toggle.click();
            await until(async () => (await shown.stage.locator('nav').count()) === 0, 'the frame is hidden');
            // The prototype alone, as it was.
            await visible(shown.stage.getByText('Count: 1'));
            expect(await toggle.getAttribute('aria-pressed')).toBe('false');
            await toggle.click();
            await visible(shown.stage.locator('nav'));
            await visible(shown.stage.locator('[data-ngp-id="n42"] lib-button'));
            await visible(shown.stage.getByText('Count: 1'));
            expect(shown.errors).toEqual([]);
            expect((await shown.violations()).filter((violation) => !violation.startsWith('font-src data'))).toEqual([]);
        });

        it('loads the page of the width it is switched to, with the prototype in it, at the height the frame was taken at', async () => {
            const shown = await host.render({ title: 'Counter', source: COUNTER, frame: framed });

            await visible(shown.stage.locator('[data-ngp-id="n42"] lib-button'));
            await shown.stage.locator('lib-button').click();
            await visible(shown.stage.getByText('Count: 1'));
            await shown.view.getByRole('button', { name: 'Mobile' }).click();
            await visible(shown.stage.locator('.ngp-frame.w-375 [data-ngp-id="n42"] lib-button'));
            await visible(shown.stage.getByText('Count: 1'));
            expect(await shown.stage.locator('.ngp-frame').count()).toBe(1);
            // Each width of a frame was taken in a window 800 px high, not on the screen of the width (812 for Mobile).
            expect(await shown.stage.locator('body').evaluate(() => ({ width: innerWidth, height: innerHeight }))).toEqual({ width: 375, height: 800 });
            await shown.view.getByRole('button', { name: 'Tablet' }).click();
            await visible(shown.stage.locator('.ngp-frame.w-768 [data-ngp-id="n42"] lib-button'));
            expect(await shown.stage.locator('body').evaluate(() => innerHeight)).toBe(800);
        });

        it('does not follow a link of the frame around a prototype', async () => {
            const shown = await host.render({ title: 'Counter', source: COUNTER, frame: framed });

            await visible(shown.stage.locator('[data-ngp-id="n42"] lib-button'));
            await shown.stage.getByRole('link', { name: 'Candidates' }).click();
            await shown.page.waitForTimeout(500);
            await visible(shown.stage.locator('nav'));
            await visible(shown.stage.locator('[data-ngp-id="n42"] lib-button'));
        });

        it('shows a prototype in an area that shows no children, an image, in a stand-in of its box', async () => {
            const name = store.save(FRAME);
            const area = (shown: ShownView): Locator => shown.stage.locator('[data-ngp-id="n9"]');
            const header = (shown: ShownView): Promise<{ x: number; y: number; width: number; height: number }> => box(shown.stage.locator('header'));

            await selectArea(name, 'n9');

            const shown = await host.render({ title: 'Counter', source: COUNTER, frame: name });

            await visible(shown.stage.locator('[data-ngp-id="n9"] lib-button'));
            // Once the logo has loaded, the stand-in takes its box, 120 × 40, and the image leaves the page.
            await until(async () => (await area(shown).count()) === 1 && (await box(area(shown))).width === 120, 'the stand-in has the box of the logo');
            expect(await area(shown).evaluate((element) => `${element.localName}.${element.className}`)).toBe('div.logo');
            expect(await box(area(shown))).toMatchObject({ width: 120, height: 40 });
            expect(await header(shown)).toMatchObject({ height: 60 });
            expect(await shown.stage.locator('img.logo').count()).toBe(0);

            const toggle = shown.view.getByRole('button', { name: 'Frame' });

            await toggle.click();
            await until(async () => (await shown.stage.locator('header').count()) === 0, 'the frame is hidden');
            await toggle.click();
            await visible(shown.stage.locator('[data-ngp-id="n9"] lib-button'));
            await until(async () => (await area(shown).count()) === 1 && (await box(area(shown))).width === 120, 'the stand-in is back, as large as the logo');
            await shown.view.getByRole('button', { name: 'Mobile' }).click();
            await visible(shown.stage.locator('.ngp-frame.w-375 [data-ngp-id="n9"] lib-button'));
            await until(
                async () => (await area(shown).count()) === 1 && (await box(area(shown))).height === 40,
                'the stand-in of the Mobile page has the box of its logo'
            );
            expect(shown.errors).toEqual([]);
        });

        it('shows the prototype alone at a width whose page does not show the area, and says so on the Frame switch', async () => {
            const name = store.save(NARROW_WITHOUT_PAGE);
            const shown = await host.render({ title: 'Counter', source: COUNTER, frame: name });
            const toggle = shown.view.getByRole('button', { name: 'Frame' });
            const alone = async (): Promise<boolean> =>
                (await shown.stage.locator('.ngp-frame').count()) === 0 && (await shown.stage.locator('lib-button').count()) === 1;

            await visible(shown.stage.locator('[data-ngp-id="n42"] lib-button'));
            await shown.stage.locator('lib-button').click();
            await visible(shown.stage.getByText('Count: 1'));
            // Tablet hides the routed page with its CSS, Mobile does not have it.
            for (const width of ['Tablet', 'Mobile']) {
                await shown.view.getByRole('button', { name: width }).click();
                await until(alone, `the prototype shows alone at ${width}`);
                await until(() => toggle.isDisabled(), `the Frame switch is off at ${width}`);
                expect(await toggle.getAttribute('aria-pressed')).toBe('false');
                expect(await toggle.getAttribute('title')).toMatch(/does not show the area/);
                // Said where everyone reads it, not only in the title of a disabled button.
                await visible(shown.view.getByRole('status').getByText(/does not show the area/));
                await visible(shown.stage.getByText('Count: 1'));
            }
            await shown.view.getByRole('button', { name: 'Desktop' }).click();
            await visible(shown.stage.locator('.ngp-frame.w-1280 [data-ngp-id="n42"] lib-button'));
            await until(async () => !(await toggle.isDisabled()), 'the Frame switch is on again');
            expect(await toggle.getAttribute('aria-pressed')).toBe('true');
            await until(
                async () =>
                    (await shown.view
                        .getByRole('status')
                        .getByText(/does not show the area/)
                        .count()) === 0,
                'the status says it no more'
            );
            await visible(shown.stage.getByText('Count: 1'));
        });

        it('shows the prototype alone when its frame cannot be loaded, and says so', async () => {
            const rendered = await host.client.callTool({ name: 'render_prototype', arguments: { title: 'Counter', source: COUNTER, frame: framed } });
            const view = rendered.structuredContent as unknown as PrototypeView;
            // A view of the prototype whose frame is gone by the time the view asks for it.
            const shown = await host.show({ ...rendered, structuredContent: { ...view, frame: { name: 'Gone Page', area: 'n42' } } });

            await visible(shown.stage.locator('lib-button'));
            await visible(shown.view.getByRole('status').getByText(/^The frame Gone Page could not be loaded: There is no frame named "Gone Page"/));
            expect(await shown.stage.locator('.ngp-frame').count()).toBe(0);
            expect(await shown.view.getByRole('button', { name: 'Frame' }).isVisible()).toBe(false);
            expect(await shown.view.getByRole('alert').count()).toBe(0);
        });

        it('starts the stage with the frame hidden when the Frame switch is turned off while the prototype loads', async () => {
            const callTool = host.client.callTool.bind(host.client);

            // The bundle comes late, as from a slow server: the designer turns the frame off before.
            host.client.callTool = (async (...args: Parameters<typeof callTool>) => {
                if (args[0].name === 'get_prototype_bundle') await new Promise((resolve) => setTimeout(resolve, 1500));
                return callTool(...args);
            }) as typeof host.client.callTool;
            try {
                const shown = await host.render({ title: 'Counter', source: COUNTER, frame: framed });
                const toggle = shown.view.getByRole('button', { name: 'Frame' });

                await visible(toggle);
                await toggle.click();
                await visible(shown.stage.locator('lib-button'));
                await shown.page.waitForTimeout(300);
                expect(await shown.stage.locator('.ngp-frame').count()).toBe(0);
                expect(await toggle.getAttribute('aria-pressed')).toBe('false');
                await toggle.click();
                await visible(shown.stage.locator('[data-ngp-id="n42"] lib-button'));
            } finally {
                host.client.callTool = callTool;
            }
        });

        describe('in a host that gives the view no CSP, as Claude Desktop does', () => {
            let open: HostSim;
            let server: Server;
            /** The requests that reached the server, by path. */
            const reached: string[] = [];

            beforeAll(async () => {
                server = createServer((request, response) => {
                    reached.push(request.url ?? '');
                    response.end('ok');
                });
                await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
                open = await openHostSim(fixture.root, { specCsp: false });
            }, 180_000);

            afterAll(async () => {
                await open?.close();
                await new Promise((resolve) => server?.close(resolve));
            });

            it('lets no request of a framed prototype leave the stage: no fetch, no image, no beacon, no navigation', async () => {
                const { port } = server.address() as AddressInfo;
                const shown = await open.render({ title: 'Leak', source: leakingPrototype(`http://127.0.0.1:${port}`), frame: framed });

                await visible(shown.stage.locator('[data-ngp-id="n42"]').getByText('Tried: 4'));
                // The violations of the stage, before its navigation is refused: Chromium then shows an error page in its place.
                await until(async () => (await shown.violations()).some((violation) => violation.startsWith('img-src')), 'the stage refused the image');

                const inStage = await shown.violations();

                // After the navigation the prototype asked for.
                await shown.page.waitForTimeout(1_000);
                expect(reached).toEqual([]);
                expect([...inStage, ...(await shown.violations())].map((violation) => violation.split(' ')[0])).toEqual(
                    expect.arrayContaining(['connect-src', 'img-src', 'frame-src'])
                );
            });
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

    it('keeps showing the prototype when the host refuses fullscreen, and says so in the toolbar', async () => {
        const shown = await host.render(
            { title: 'Sign up', source: SIGN_UP },
            { hostContext: { availableDisplayModes: ['inline', 'fullscreen'] }, refuseDisplayMode: true }
        );

        await untilShown(shown);
        await shown.view.getByRole('button', { name: 'Fullscreen' }).click();
        await visible(shown.view.getByRole('status').getByText(/The chat did not change the display mode/));
        expect(shown.displayModes).toEqual(['fullscreen']);
        expect(await shown.view.locator('.stage').getAttribute('data-state')).toBe('shown');
        expect(await shown.view.getByRole('alert').count()).toBe(0);
        await visible(shown.stage.getByText('Fixture'));
    });
});
