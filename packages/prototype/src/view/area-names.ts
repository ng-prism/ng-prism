import { humanizeTag } from '../shared/humanize-tag.js';

/** What a landmark is called in the label of an area, by its ARIA role. */
const LANDMARK_NAMES = new Map([
    ['main', 'Main content'],
    ['navigation', 'Navigation'],
    ['banner', 'Header'],
    ['complementary', 'Sidebar'],
    ['contentinfo', 'Footer'],
    ['search', 'Search']
]);

/** The landmark role of the elements that have one by their tag: `header` and `footer` only outside a section (see `landmarkOf`). */
const TAG_LANDMARKS = new Map([
    ['main', 'main'],
    ['nav', 'navigation'],
    ['aside', 'complementary'],
    ['search', 'search'],
    ['header', 'banner'],
    ['footer', 'contentinfo']
]);

/**
 * The roles ARIA knows, as the structure of a frame takes them (frame/structure.ts, which runs in the page on its own and
 * cannot share this list), but the landmarks (named above), `heading` (named by its text) and the roles that say nothing
 * of what an area is: `none`, `presentation`, `generic`.
 */
const ROLES = new Set(
    (
        'alert alertdialog application article blockquote button caption cell checkbox code columnheader combobox definition deletion dialog ' +
        'directory document emphasis feed figure form grid gridcell group img image insertion link list listbox listitem log mark marquee math ' +
        'menu menubar menuitem menuitemcheckbox menuitemradio meter note option paragraph progressbar radio radiogroup region row rowgroup ' +
        'rowheader scrollbar searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term ' +
        'textbox time timer toolbar tooltip tree treegrid treeitem'
    ).split(' ')
);

/** The name of a role made of words, or not called by itself; any other role is called by itself, capitalised. */
const ROLE_NAMES = new Map([
    ['alertdialog', 'Alert dialog'],
    ['columnheader', 'Column header'],
    ['gridcell', 'Grid cell'],
    ['img', 'Image'],
    ['listbox', 'List box'],
    ['listitem', 'List item'],
    ['menubar', 'Menu bar'],
    ['menuitem', 'Menu item'],
    ['menuitemcheckbox', 'Menu item checkbox'],
    ['menuitemradio', 'Menu item radio'],
    ['progressbar', 'Progress bar'],
    ['radiogroup', 'Radio group'],
    ['rowgroup', 'Row group'],
    ['rowheader', 'Row header'],
    ['scrollbar', 'Scroll bar'],
    ['searchbox', 'Search box'],
    ['spinbutton', 'Spin button'],
    ['tablist', 'Tab list'],
    ['tabpanel', 'Tab panel'],
    ['textbox', 'Text box'],
    ['treegrid', 'Tree grid'],
    ['treeitem', 'Tree item']
]);

/** The elements inside which a `header` or a `footer` belongs to the section and is no landmark of the page. */
const SECTIONING = 'article, aside, main, nav, section';

const HEADING = 'h1, h2, h3, h4, h5, h6, [role="heading"]';

/** The longest label, in characters: a longer heading is cut, with an ellipsis. */
const MAX_LENGTH = 48;

/**
 * What the stage calls an area of a frame in its outline: the name of its landmark (`Main content`, `Navigation`,
 * `Header`, `Sidebar`, `Footer`, `Search`), else the name of its ARIA role (`List`, `Dialog`, `Tab panel`), else the
 * text of the first heading in it (the element itself included), else a component's tag without its prefix as words
 * (`app-candidates-page` → `Candidates Page`), else the tag.
 *
 * The heading's text is page data: the label shows it to the designer in the stage only, and nothing of it goes to the
 * view's chrome, the server or the model, which know an area by its tag and size.
 */
export function areaName(element: Element): string {
    const landmark = landmarkOf(element);

    if (landmark !== undefined) return landmark;
    return roleName(element) ?? headingText(element) ?? humanizeTag(element.localName) ?? element.localName;
}

/** The name of the element's explicit ARIA role, of those in {@link ROLES}. */
function roleName(element: Element): string | undefined {
    const role = (element.getAttribute('role') ?? '').trim().toLowerCase().split(/\s+/)[0];

    if (!ROLES.has(role)) return undefined;
    return ROLE_NAMES.get(role) ?? `${role.charAt(0).toUpperCase()}${role.slice(1)}`;
}

/**
 * The name of the landmark `element` is, as the structure of a frame tells landmarks: by its `role` when it has one,
 * else by its tag.
 */
function landmarkOf(element: Element): string | undefined {
    const role = (element.getAttribute('role') ?? '').trim().toLowerCase().split(/\s+/)[0];

    if (role !== '') return LANDMARK_NAMES.get(role);

    const tag = element.localName;

    if ((tag === 'header' || tag === 'footer') && (element.parentElement?.closest(SECTIONING) ?? null) !== null) return undefined;

    const landmark = TAG_LANDMARKS.get(tag);

    return landmark === undefined ? undefined : LANDMARK_NAMES.get(landmark);
}

/** The text of the first heading in `element`, or of `element` itself, that has any: its white space collapsed, cut at {@link MAX_LENGTH}. */
function headingText(element: Element): string | undefined {
    const headings = element.matches(HEADING) ? [element] : Array.from(element.querySelectorAll(HEADING));

    for (const heading of headings) {
        const text = (heading.textContent ?? '').replace(/\s+/g, ' ').trim();

        if (text !== '') return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1).trimEnd()}…` : text;
    }
    return undefined;
}
