/// <reference lib="dom" />
import { FRAME_ID_ATTRIBUTE } from '../shared/frame-structure.js';
import type { RedactRule } from '../shared/prototype-config.types.js';
import { redactText } from './redact.js';
import { describeStructure, type FrameStructure } from './structure.js';

export { FRAME_ID_ATTRIBUTE };

/** An image or font that the lifted page refers to, by its absolute URL: `__ngp_asset_<index>__` in the HTML and CSS. */
export interface PageAsset {
    url: string;
    kind: 'image' | 'font';
}

/** What the lift sends into the page for one width; plain data, as it goes as JSON. */
export interface LiftPageInput {
    /** The first width: the elements get their ids, and the structure is described. */
    first: boolean;
    redact: RedactRule[];
    /** The text of each stylesheet of another origin, whose rules the page may not read, by its URL (fetched by the server). */
    foreignSheets: Record<string, string>;
    /** The id of the guide bar's element, which is left out. */
    guideId: string;
    idAttribute: string;
}

/** What the page gives back for one width. */
export interface LiftedPage {
    /** The frame's root element, `<div class="ngp-frame …">`, with the content of `body`: no scripts, redacted. */
    html: string;
    /** The rules of the page that are used at this width, not yet scoped. */
    css: string;
    /** The images and fonts that `html` and `css` refer to as `__ngp_asset_<index>__`, by index. */
    assets: PageAsset[];
    /** The structure, at the first width only. */
    structure?: FrameStructure;
}

/**
 * The script the lift runs in the page for one width (`page.evaluate`): `liftPage` with `describeStructure` and
 * `redactText`, as source, and the input as JSON.
 */
export function liftPageScript(input: LiftPageInput): string {
    return `(${liftPage.toString()})(${JSON.stringify(input)}, ${describeStructure.toString()}, ${redactText.toString()})`;
}

/**
 * Lifts the page at the width it has, in the browser:
 *
 * 1. Waits for the fonts and a frame of the page. On the first width, gives every element of `body` its id
 *    (`data-ngp-id`, `n1`, `n2`, … in document order; the live elements keep it until the lift ends), and describes the
 *    structure.
 * 2. Collects the CSS that is used: style rules whose selector (without pseudo-classes and pseudo-elements) matches an
 *    element, `@media`, `@supports` and `@layer` with the rules of them that are used (a media query only if it
 *    matches at this width), `@keyframes` that the used rules name, `@property`, and the custom properties of `:root`
 *    as they are. Of the `@font-face` rules only the faces the page loaded or still loads (`document.fonts`, by family,
 *    style, weight, stretch and unicode-range) whose family the used rules name, each with its `local()` sources and
 *    the one file of its `src` that Chrome takes, the first in a format it knows. A stylesheet of another origin, which the page may not
 *    read, comes as text in `foreignSheets`. Every `url()` becomes absolute, and an image or font becomes a token of
 *    `assets`.
 * 3. Clones `body` into a document without a window (which loads nothing and runs nothing), and from the live elements
 *    puts what the designer typed and picked into attributes (no password), the current source into each image, and an
 *    empty box of the same size in place of an `iframe`, `canvas`, `video`, `embed` or `object`. Leaves out scripts,
 *    `noscript`, `template`, `style`, `link`, comments, event handlers and Angular's `ng-reflect-*`.
 * 4. Redacts the clone, before anything of it leaves the page: `selector` rules replace the text of the elements they
 *    match in the live page, `pattern` rules the text and the attributes `alt`, `title`, `placeholder`, `value` and
 *    `aria-label` (and `aria-description`, `aria-valuetext`). The live page is not changed. A `selector` that does not
 *    parse fails the lift before anything else, with an error that names it: it would redact nothing.
 * 5. Gives back the clone as the frame's root element: a `div.ngp-frame` with the classes and attributes of `html` and
 *    `body`, which the scoped CSS names as the root.
 *
 * It runs from source in the page, so it uses nothing outside itself (its helpers come as arguments), and only syntax
 * that every compiler of the package leaves without helpers: no object spread or rest, no class.
 */
export async function liftPage(input: LiftPageInput, describe: typeof describeStructure, redact: typeof redactText): Promise<LiftedPage> {
    const REDACT_MARK = 'data-ngp-redact';
    const REMOVED = 'script, noscript, template, style, link, meta, base';
    const PLACEHOLDERS = ['iframe', 'canvas', 'video', 'embed', 'object'];
    const REDACTED_ATTRIBUTES = ['alt', 'title', 'placeholder', 'value', 'aria-label', 'aria-description', 'aria-valuetext'];
    const URL_FUNCTION = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)"'\s]*))\s*\)/gi;
    /** The formats of a font file that Chrome takes, as `format()` names them. */
    const FONT_FORMATS = /^(?:woff2|woff|truetype|opentype|collection)(?:-variations)?$/i;
    const SVG = 'http://www.w3.org/2000/svg';

    const patterns = input.redact.filter((rule) => 'pattern' in rule);
    const selectors = input.redact.filter((rule): rule is { selector: string; replacement: string } => 'selector' in rule);
    const assets: PageAsset[] = [];
    const assetIndex = new Map<string, number>();

    // A rule that is no selector would match nothing and let its text through: such a page is not taken at all.
    for (const rule of selectors) {
        try {
            document.createDocumentFragment().querySelector(rule.selector);
        } catch {
            throw new Error(
                `The redaction rule { selector: ${JSON.stringify(rule.selector)} } is no valid CSS selector, so the page is not taken: fix it in the frame.redact of ng-prism.prototype.ts.`
            );
        }
    }

    const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

    await Promise.race([document.fonts.ready, wait(2000)]);
    await Promise.race([new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))), wait(200)]);

    /** `__ngp_asset_<index>__` for an image or font of the web; anything else (`data:`, `blob:`, a fragment) as it is. */
    function assetRef(value: string, base: string, kind: PageAsset['kind']): string {
        let url: URL;

        try {
            url = new URL(value.trim(), base);
        } catch {
            return value;
        }
        if (value.trim().charAt(0) === '#' || (url.protocol !== 'http:' && url.protocol !== 'https:')) return value;

        let index = assetIndex.get(url.href);

        if (index === undefined) {
            index = assets.length;
            assets.push({ url: url.href, kind });
            assetIndex.set(url.href, index);
        }
        return `__ngp_asset_${index}__`;
    }

    /** `text` with each `url()` absolute, an image or font of the web as its token. */
    function rewriteUrls(text: string, base: string, kind: PageAsset['kind']): string {
        return text.replace(URL_FUNCTION, (call: string, double?: string, single?: string, bare?: string) => {
            const value = double !== undefined ? double : single !== undefined ? single : bare || '';
            const ref = assetRef(value, base, kind);

            return ref === value ? call : `url("${ref}")`;
        });
    }

    // 1. Ids and structure.
    const guide = document.getElementById(input.guideId);

    if (guide !== null) guide.remove();
    if (input.first) {
        let next = 1;
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
            acceptNode(node) {
                const element = node as Element;

                if (element.matches(REMOVED)) return NodeFilter.FILTER_REJECT;
                return element.namespaceURI === SVG && element.localName !== 'svg' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
            }
        });

        document.body.setAttribute(input.idAttribute, `n${next++}`);
        while (walker.nextNode() !== null) (walker.currentNode as Element).setAttribute(input.idAttribute, `n${next++}`);
    }

    // The elements whose text a selector rule replaces, marked in the live page until the clone is taken.
    const marked: Element[] = [];

    selectors.forEach((rule, index) => {
        // Each selector parses (checked above).
        const matches = Array.from(document.body.querySelectorAll(rule.selector));

        if (document.body.matches(rule.selector)) matches.push(document.body);
        for (const element of matches) {
            element.setAttribute(REDACT_MARK, String(index));
            marked.push(element);
        }
    });

    let structure: FrameStructure | undefined;
    let clone: HTMLElement;
    const inert = document.implementation.createHTMLDocument('');

    try {
        if (input.first)
            structure = describe({ idAttribute: input.idAttribute, redactedAttribute: REDACT_MARK, redact: patterns, maxNodes: 600, maxClasses: 5, minSize: 4 }, redact);
        clone = inert.importNode(document.body, true);
    } finally {
        for (const element of marked) element.removeAttribute(REDACT_MARK);
    }

    // 2. The CSS that is used.
    const usedSelectors = new Map<string, boolean>();

    /** The selector without its pseudo-classes and pseudo-elements: `.a:hover > ::before` is `.a > *`. */
    function withoutPseudo(selector: string): string {
        let out = '';
        let at = 0;

        while (at < selector.length) {
            const char = selector.charAt(at);

            if (char === '\\') {
                out += selector.slice(at, at + 2);
                at += 2;
            } else if (char === '"' || char === "'" || char === '[') {
                const close = char === '[' ? ']' : char;
                let end = at + 1;

                while (end < selector.length && selector.charAt(end) !== close) end += selector.charAt(end) === '\\' ? 2 : 1;
                out += selector.slice(at, end + 1);
                at = end + 1;
            } else if (char === ':') {
                if (out === '' || /[\s>+~(,]$/.test(out)) out += '*';
                at += selector.charAt(at + 1) === ':' ? 2 : 1;
                while (at < selector.length && /[\w-]/.test(selector.charAt(at))) at += 1;
                if (selector.charAt(at) === '(') {
                    let depth = 0;

                    do {
                        const inner = selector.charAt(at);

                        if (inner === '(') depth += 1;
                        else if (inner === ')') depth -= 1;
                        at += inner === '\\' ? 2 : 1;
                    } while (depth > 0 && at < selector.length);
                }
            } else {
                out += char;
                at += 1;
            }
        }
        return out;
    }

    function isUsed(selectorText: string): boolean {
        let used = usedSelectors.get(selectorText);

        if (used === undefined) {
            try {
                used = document.querySelector(withoutPseudo(selectorText)) !== null;
            } catch {
                used = true;
            }
            usedSelectors.set(selectorText, used);
        }
        return used;
    }

    // Kept only if the page loaded them, and keyframes only if the used rules name them: the URLs of a face become assets
    // once that is known, so that no unused font is fetched.
    const fontFaces: { family: string; face: string; text: string; base: string }[] = [];
    const keyframes: { name: string; text: string }[] = [];

    /** A family name as the browser compares it: `"Source Sans Pro"` is `source sans pro`. */
    function familyName(value: string): string {
        return value
            .trim()
            .replace(/^["']|["']$/g, '')
            .toLowerCase();
    }

    /**
     * What tells a face from the other faces of `family`: its style, weight, stretch and unicode-range as the browser
     * writes them in a `FontFace`, a face of `document.fonts` and one made from the descriptors of a rule alike.
     */
    function faceKey(family: string, face: FontFace): string {
        return [familyName(family), face.style, face.weight, face.stretch, face.unicodeRange].join('|');
    }

    /** The face of an `@font-face` rule, through a `FontFace` of its descriptors, which loads nothing. */
    function ruleFaceKey(family: string, descriptors: CSSStyleDeclaration): string {
        const given: FontFaceDescriptors = {};
        const style = descriptors.getPropertyValue('font-style');
        const weight = descriptors.getPropertyValue('font-weight');
        const stretch = descriptors.getPropertyValue('font-stretch');
        const unicodeRange = descriptors.getPropertyValue('unicode-range');

        // One that is not given stays the default: an empty one would not parse.
        if (style !== '') given.style = style;
        if (weight !== '') given.weight = weight;
        if (stretch !== '') given.stretch = stretch;
        if (unicodeRange !== '') given.unicodeRange = unicodeRange;
        return faceKey(family, new FontFace('ngp', 'local("ngp")', given));
    }

    /** The entries of a comma-separated list, such as the sources of `src`, with the commas inside quotes and brackets. */
    function listEntries(value: string): string[] {
        const entries: string[] = [];
        let depth = 0;
        let quote = '';
        let start = 0;

        for (let at = 0; at < value.length; at += 1) {
            const char = value.charAt(at);

            if (char === '\\') at += 1;
            else if (quote !== '') quote = char === quote ? '' : quote;
            else if (char === '"' || char === "'") quote = char;
            else if (char === '(') depth += 1;
            else if (char === ')') depth -= 1;
            else if (char === ',' && depth === 0) {
                entries.push(value.slice(start, at).trim());
                start = at + 1;
            }
        }
        entries.push(value.slice(start).trim());
        return entries.filter((entry) => entry !== '');
    }

    /**
     * The `src` of a face as Chrome uses it: its `local()` sources, and of its files only the first in a format Chrome
     * takes (or of no `format()`), which is the one it loads; a face lists the same font as woff2, woff and ttf.
     */
    function takenSources(src: string): string {
        const kept: string[] = [];
        let file = false;

        for (const entry of listEntries(src)) {
            const format = /format\(\s*["']?([\w-]+)["']?\s*\)/i.exec(entry.replace(URL_FUNCTION, ''));

            if (/^local\(/i.test(entry)) kept.push(entry);
            else if (!file && (format === null || FONT_FORMATS.test(format[1]))) {
                kept.push(entry);
                file = true;
            }
        }
        return kept.join(', ');
    }

    /** An `@font-face` rule with its descriptors as they are, and its `src` as Chrome uses it. */
    function fontFaceText(descriptors: CSSStyleDeclaration): string {
        let text = '';

        for (const name of Array.from(descriptors)) {
            const value = descriptors.getPropertyValue(name);

            text += `${name}: ${name === 'src' ? takenSources(value) : value}; `;
        }
        return `@font-face { ${text}}`;
    }

    function matches(media: string): boolean {
        return media === '' || matchMedia(media).matches;
    }

    function visitSheet(sheet: CSSStyleSheet, base: string): string {
        if (sheet.disabled || !matches(sheet.media.mediaText)) return '';

        let rules: CSSRuleList | null = null;

        try {
            rules = sheet.cssRules;
        } catch {
            rules = null;
        }
        if (rules === null) {
            const text = sheet.href === null ? undefined : input.foreignSheets[sheet.href];

            if (text === undefined) return '';

            const readable = new CSSStyleSheet();

            try {
                readable.replaceSync(text);
            } catch {
                return '';
            }
            rules = readable.cssRules;
        }
        return visitRules(rules, sheet.href || base);
    }

    function visitRules(rules: CSSRuleList, base: string): string {
        let out = '';

        for (const rule of Array.from(rules)) {
            if (rule instanceof CSSStyleRule) {
                if (isUsed(rule.selectorText)) out += rewriteUrls(rule.cssText, base, 'image');
            } else if (rule instanceof CSSImportRule) {
                const imported = rule.styleSheet;

                if (imported !== null && matches(rule.media.mediaText)) {
                    const inner = visitSheet(imported, imported.href || base);

                    out += rule.layerName === null ? inner : `@layer${rule.layerName === '' ? '' : ` ${rule.layerName}`}{${inner}}`;
                }
            } else if (rule instanceof CSSMediaRule) {
                const inner = matches(rule.media.mediaText) ? visitRules(rule.cssRules, base) : '';

                if (inner !== '') out += `@media ${rule.media.mediaText}{${inner}}`;
            } else if (rule instanceof CSSSupportsRule) {
                const inner = CSS.supports(rule.conditionText) ? visitRules(rule.cssRules, base) : '';

                if (inner !== '') out += `@supports ${rule.conditionText}{${inner}}`;
            } else if (rule instanceof CSSFontFaceRule) {
                const family = familyName(rule.style.getPropertyValue('font-family'));

                fontFaces.push({ family, face: ruleFaceKey(family, rule.style), text: fontFaceText(rule.style), base });
            } else if (rule instanceof CSSKeyframesRule) {
                keyframes.push({ name: rule.name.toLowerCase(), text: rule.cssText });
            } else if (rule instanceof CSSLayerStatementRule || rule instanceof CSSPropertyRule) {
                out += rule.cssText;
            } else if (rule instanceof CSSLayerBlockRule) {
                const inner = visitRules(rule.cssRules, base);

                if (inner !== '' || rule.name !== '') out += `@layer${rule.name === '' ? '' : ` ${rule.name}`}{${inner}}`;
            } else if (rule instanceof CSSGroupingRule) {
                // @container, @scope, @starting-style and what else holds rules: kept with what of it is used.
                const inner = visitRules(rule.cssRules, base);
                const text = rule.cssText;

                if (inner !== '') out += `${text.slice(0, text.indexOf('{'))}{${inner}}`;
            }
        }
        return out;
    }

    let rulesCss = '';

    for (const sheet of Array.from(document.styleSheets)) rulesCss += visitSheet(sheet, document.baseURI);
    for (const sheet of Array.from(document.adoptedStyleSheets)) rulesCss += visitSheet(sheet, document.baseURI);

    const rootStyle = getComputedStyle(document.documentElement);
    let rootProperties = '';

    for (const name of Array.from(rootStyle)) {
        if (name.indexOf('--') === 0) rootProperties += `${name}: ${rootStyle.getPropertyValue(name).trim()}; `;
    }
    rootProperties = rootProperties === '' ? '' : rewriteUrls(`:root { ${rootProperties}}`, document.baseURI, 'image');

    // Keyframes are used if the used rules name them, also through a custom property. A face is, if the page loaded it,
    // at this width or before, and the used rules name its family: a page may offer dozens of faces, each in several
    // formats, and load a handful. One it still loads when the wait for the fonts ends counts too, since Chrome loads
    // only a face that text needs. The faces of a stylesheet of another origin are in `document.fonts` as well.
    const usedText = (rootProperties + rulesCss).toLowerCase();
    const loadedFaces: string[] = [];

    document.fonts.forEach((face) => {
        if (face.status === 'loaded' || face.status === 'loading') loadedFaces.push(faceKey(face.family, face));
    });

    const css =
        fontFaces
            .filter(({ family, face }) => family !== '' && usedText.indexOf(family) !== -1 && loadedFaces.indexOf(face) !== -1)
            .map(({ text, base }) => rewriteUrls(text, base, 'font'))
            .join('') +
        keyframes
            .filter(({ name }) => usedText.indexOf(name) !== -1)
            .map(({ text }) => text)
            .join('') +
        rootProperties +
        rulesCss;

    // 3. The clone, with the state of the live elements.
    const live = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    const copy = inert.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT);
    const replaced: [Element, Element | null][] = [];
    let original: Node | null = live.currentNode;
    let copied: Node | null = copy.currentNode;

    while (original !== null && copied !== null) {
        const from = original as Element;
        const to = copied as Element;
        const tag = from.localName;

        if (PLACEHOLDERS.indexOf(tag) !== -1 && from instanceof HTMLElement) {
            const box = inert.createElement('div');
            const display = getComputedStyle(from).display;
            const className = from.getAttribute('class');

            if (className !== null) box.setAttribute('class', className);
            if (from.hasAttribute(input.idAttribute)) box.setAttribute(input.idAttribute, from.getAttribute(input.idAttribute) || '');
            box.setAttribute('data-ngp-placeholder', tag);
            box.setAttribute(
                'style',
                `display: ${display === 'none' ? 'none' : display.indexOf('inline') === 0 ? 'inline-block' : 'block'}; width: ${from.offsetWidth}px; height: ${from.offsetHeight}px; box-sizing: border-box; background: rgb(127 127 127 / 12%);`
            );
            replaced.push([to, box]);
        } else if (from instanceof HTMLInputElement) {
            if (from.type === 'checkbox' || from.type === 'radio') to.toggleAttribute('checked', from.checked);
            else if (from.type === 'password' || from.type === 'hidden' || from.type === 'file') to.removeAttribute('value');
            else to.setAttribute('value', from.value);
        } else if (from instanceof HTMLTextAreaElement) {
            to.textContent = from.value;
        } else if (from instanceof HTMLOptionElement) {
            to.toggleAttribute('selected', from.selected);
        } else if (from instanceof HTMLImageElement) {
            const source = from.currentSrc || from.getAttribute('src') || '';

            to.removeAttribute('srcset');
            to.removeAttribute('sizes');
            to.removeAttribute('loading');
            if (source === '') to.removeAttribute('src');
            else to.setAttribute('src', assetRef(source, document.baseURI, 'image'));
            if (!to.hasAttribute('width') && !to.hasAttribute('height') && from.width > 0) {
                to.setAttribute('width', String(from.width));
                to.setAttribute('height', String(from.height));
            }
        } else if (tag === 'source' && from.parentElement !== null && from.parentElement.localName === 'picture') {
            replaced.push([to, null]);
        }

        const inline = to.getAttribute('style');

        if (inline !== null && inline.indexOf('url(') !== -1) to.setAttribute('style', rewriteUrls(inline, document.baseURI, 'image'));
        original = live.nextNode();
        copied = copy.nextNode();
    }
    for (const [element, replacement] of replaced) {
        if (replacement === null) element.remove();
        else element.replaceWith(replacement);
    }
    for (const element of Array.from(clone.querySelectorAll(`${REMOVED}, #${CSS.escape(input.guideId)}`))) element.remove();

    const comments = inert.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
    const dropped: Node[] = [];

    while (comments.nextNode() !== null) dropped.push(comments.currentNode);
    for (const comment of dropped) if (comment.parentNode !== null) comment.parentNode.removeChild(comment);

    // 4. Redaction, before anything of the clone leaves the page.
    const elements = [clone as Element].concat(Array.from(clone.querySelectorAll('*')));

    for (const element of elements) {
        const mark = element.getAttribute(REDACT_MARK);

        if (mark !== null) element.textContent = selectors[Number(mark)].replacement;
    }
    for (const element of Array.from(clone.querySelectorAll('*'))) cleanAttributes(element);

    const texts = inert.createTreeWalker(clone, NodeFilter.SHOW_TEXT);

    while (texts.nextNode() !== null) {
        const text = texts.currentNode;

        text.nodeValue = redact(text.nodeValue || '', patterns);
    }

    /** Leaves out handlers, Angular's debug attributes and `javascript:` addresses, and redacts the attributes that say something. */
    function cleanAttributes(element: Element): void {
        for (const attribute of Array.from(element.attributes)) {
            const name = attribute.name.toLowerCase();

            if (name.indexOf('on') === 0 || name.indexOf('ng-reflect-') === 0 || name === REDACT_MARK) element.removeAttribute(attribute.name);
            else if (/^\s*javascript:/i.test(attribute.value)) element.removeAttribute(attribute.name);
            else if ((name === 'src' || name === 'srcset') && element.localName !== 'img') element.removeAttribute(attribute.name);
            else if (REDACTED_ATTRIBUTES.indexOf(name) !== -1) element.setAttribute(attribute.name, redact(attribute.value, patterns));
        }
    }

    // 5. The root: html and body in one element, which the scoped CSS calls `.ngp-frame`.
    const root = inert.createElement('div');
    const classes = ['ngp-frame'];
    const styles: string[] = [];
    const attributes: [string, string][] = [];

    for (const source of [document.documentElement, document.body]) {
        for (const attribute of Array.from(source.attributes)) {
            const name = attribute.name.toLowerCase();

            if (name === 'class') {
                for (const className of attribute.value.split(/\s+/)) if (className !== '' && classes.indexOf(className) === -1) classes.push(className);
            } else if (name === 'style') {
                if (attribute.value.trim() !== '') styles.push(rewriteUrls(attribute.value.trim().replace(/;?$/, ';'), document.baseURI, 'image'));
            } else if (name !== input.idAttribute && name !== 'title' && name !== REDACT_MARK && name.indexOf('on') !== 0 && name.indexOf('ng-reflect-') !== 0) {
                attributes.push([attribute.name, REDACTED_ATTRIBUTES.indexOf(name) === -1 ? attribute.value : redact(attribute.value, patterns)]);
            }
        }
    }
    root.setAttribute('class', classes.join(' '));
    root.setAttribute(input.idAttribute, document.body.getAttribute(input.idAttribute) || '');
    for (const [name, value] of attributes) root.setAttribute(name, value);
    if (styles.length > 0) root.setAttribute('style', styles.join(' '));
    while (clone.firstChild !== null) root.appendChild(clone.firstChild);

    return { html: root.outerHTML, css, assets, structure };
}

/** The URLs of the stylesheets of the page that it may not read, from another origin without CORS (`page.evaluate`). */
export function listForeignSheets(): string[] {
    const hrefs: string[] = [];
    const visit = (sheet: CSSStyleSheet): void => {
        let rules: CSSRuleList | null = null;

        try {
            rules = sheet.cssRules;
        } catch {
            rules = null;
        }
        if (rules === null) {
            if (sheet.href !== null && hrefs.indexOf(sheet.href) === -1) hrefs.push(sheet.href);
            return;
        }
        for (const rule of Array.from(rules)) if (rule instanceof CSSImportRule && rule.styleSheet !== null) visit(rule.styleSheet);
    };

    for (const sheet of Array.from(document.styleSheets)) visit(sheet);
    return hrefs;
}

/** Takes the ids of the lift off the live elements again (`page.evaluate`). */
export function forgetIds(attribute: string): void {
    for (const element of Array.from(document.querySelectorAll(`[${attribute}]`))) element.removeAttribute(attribute);
}
