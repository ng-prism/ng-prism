/// <reference lib="dom" />
import type { RedactRule } from '../shared/prototype-config.types.js';
import type { redactText as RedactText } from './redact.js';

/** A landmark of the page, from an element's role or its tag (`<nav>` is `navigation`). */
export type FrameLandmark = 'banner' | 'navigation' | 'main' | 'complementary' | 'contentinfo' | 'search' | 'form' | 'region';

/**
 * An element of a lifted page, as the model sees it: what it is and how large, never what it says. Of its attributes
 * only `class` and `role`; no text, no image, no other attribute value.
 */
export interface FrameNode {
    /** The element's `data-ngp-id` in the frame's HTML (`n42`): what an area of the frame is named by. */
    id: string;
    /** The element's tag, a component's selector for a component (`app-candidate-card`). */
    tag: string;
    /** An explicit ARIA role, one of the roles ARIA knows. */
    role?: string;
    landmark?: FrameLandmark;
    heading?: 1 | 2 | 3 | 4 | 5 | 6;
    /** At most five of its classes, without Angular's own (`ng-star-inserted`, `ng-valid`, …). */
    classes?: string[];
    /** Its size at the width of 1280 px, in CSS px. */
    size: { width: number; height: number };
    /** A `<router-outlet>`: the element after it is the content of the route. */
    outlet?: true;
    children?: FrameNode[];
}

/** The elements of a lifted page that can be seen, at 1280 px: `body` at the root. */
export interface FrameStructure {
    root: FrameNode;
    /** Set when nodes were left out to stay within the limit, the deepest first. */
    truncated?: true;
}

/** What `describeStructure` needs to know; all of it plain data, as it is sent into the page. */
export interface StructureOptions {
    /** The attribute that holds each element's id. */
    idAttribute: string;
    /** The attribute that marks an element whose text a `selector` rule replaces: its children are not described. */
    redactedAttribute: string;
    /** The `pattern` rules of the redaction: a class they would change is left out. */
    redact: RedactRule[];
    maxNodes: number;
    maxClasses: number;
    /** An element narrower or lower than this, in px, is left out (its children may stay). */
    minSize: number;
}

/**
 * Describes the elements of the page in the browser, in the same `page.evaluate` as the lift at 1280 px (see
 * lift-page.ts), which hands it over as source with `redactText`. It reads the live elements and their layout, and
 * gives the model a tree of what can be seen:
 *
 * - Only elements: no text, no attribute value but `class` and `role`.
 * - What is not shown is left out (`display: none`, `opacity: 0`, `<template>`, scripts and styles), and so is an
 *   element smaller than `minSize` in either direction, `visibility: hidden` or `display: contents`, whose children
 *   take its place.
 * - A chain of plain `div`s and `span`s (no role, no landmark, no heading, no hyphen in the tag) is drawn together onto
 *   the one child at its end. A `<router-outlet>` is kept, whatever its size, as `outlet: true`.
 * - At most `maxNodes` nodes: the deepest go first, and the structure is `truncated`. At most `maxClasses` classes.
 *
 * It uses nothing outside itself and only syntax that every compiler of the package leaves without helpers.
 */
export function describeStructure(options: StructureOptions, redactText: typeof RedactText): FrameStructure {
    const LANDMARKS = ['banner', 'navigation', 'main', 'complementary', 'contentinfo', 'search', 'form', 'region'];
    /** The roles ARIA knows: a `role` that is none of them is no role, and might be anything. */
    const ROLES = (
        'alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo ' +
        'definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img image insertion link list ' +
        'listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option ' +
        'paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton ' +
        'status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem'
    ).split(' ');
    const SKIPPED = ['script', 'style', 'link', 'meta', 'base', 'template', 'noscript', 'title'];
    /** Angular's own classes (animations, forms), which say nothing about the element. */
    const NOISE = /^(?:ng-star-inserted$|ng-tns-|ng-trigger|ng-animat|ng-(?:untouched|touched|pristine|dirty|valid|invalid|pending)$)/;
    /** A class that looks like data rather than a name: a long number or an address. */
    const DATA_LIKE = /\d{4,}|@/;
    const SECTIONING = 'article, aside, main, nav, section';

    function roleOf(element: Element): string | undefined {
        const role = (element.getAttribute('role') || '').trim().toLowerCase().split(/\s+/)[0];

        return ROLES.indexOf(role) === -1 ? undefined : role;
    }

    function isNamed(element: Element): boolean {
        return element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby') || element.hasAttribute('title');
    }

    function landmarkOf(element: Element, tag: string, role: string | undefined): FrameLandmark | undefined {
        if (role !== undefined) return LANDMARKS.indexOf(role) === -1 ? undefined : (role as FrameLandmark);
        if (tag === 'nav') return 'navigation';
        if (tag === 'main') return 'main';
        if (tag === 'aside') return 'complementary';
        if (tag === 'search') return 'search';
        if (tag === 'header' || tag === 'footer') {
            const parent = element.parentElement;

            if (parent !== null && parent.closest(SECTIONING) !== null) return undefined;
            return tag === 'header' ? 'banner' : 'contentinfo';
        }
        if ((tag === 'form' || tag === 'section') && isNamed(element)) return tag === 'form' ? 'form' : 'region';
        return undefined;
    }

    function headingOf(tag: string, role: string | undefined, element: Element): FrameNode['heading'] {
        if (/^h[1-6]$/.test(tag)) return Number(tag.charAt(1)) as FrameNode['heading'];
        if (role !== 'heading') return undefined;

        const level = Number(element.getAttribute('aria-level'));

        return (level >= 1 && level <= 6 ? Math.floor(level) : 2) as FrameNode['heading'];
    }

    function classesOf(element: Element): string[] {
        const classes: string[] = [];

        for (const name of Array.from(element.classList)) {
            if (classes.length === options.maxClasses) break;
            if (NOISE.test(name) || DATA_LIKE.test(name) || redactText(name, options.redact) !== name) continue;
            classes.push(name);
        }
        return classes;
    }

    function sizeOf(rect: DOMRect): FrameNode['size'] {
        return { width: Math.round(rect.width), height: Math.round(rect.height) };
    }

    /** The nodes `element` adds to its parent's children: itself, or what takes its place, or nothing. */
    function visit(element: Element): FrameNode[] {
        const tag = element.localName;
        const id = element.getAttribute(options.idAttribute);

        if (SKIPPED.indexOf(tag) !== -1) return [];
        if (tag === 'router-outlet') return id === null ? [] : [{ id, tag, size: sizeOf(element.getBoundingClientRect()), outlet: true }];

        const style = getComputedStyle(element);

        if (style.display === 'none' || style.opacity === '0') return [];

        const children: FrameNode[] = [];

        if (tag !== 'svg' && !element.hasAttribute(options.redactedAttribute)) {
            for (const child of Array.from(element.children)) children.push(...visit(child));
        }

        const rect = element.getBoundingClientRect();

        if (id === null || style.display === 'contents' || style.visibility !== 'visible' || rect.width < options.minSize || rect.height < options.minSize)
            return children;

        const role = roleOf(element);
        const landmark = landmarkOf(element, tag, role);
        const heading = headingOf(tag, role, element);

        if ((tag === 'div' || tag === 'span') && role === undefined && landmark === undefined && heading === undefined && children.length === 1) return children;

        const node: FrameNode = { id, tag, size: sizeOf(rect) };
        const classes = classesOf(element);

        if (role !== undefined) node.role = role;
        if (landmark !== undefined) node.landmark = landmark;
        if (heading !== undefined) node.heading = heading;
        if (classes.length > 0) node.classes = classes;
        if (children.length > 0) node.children = children;
        return [node];
    }

    const body = document.body;
    const children: FrameNode[] = [];

    for (const child of Array.from(body.children)) children.push(...visit(child));

    const root: FrameNode = {
        id: body.getAttribute(options.idAttribute) || '',
        tag: 'body',
        size: { width: Math.round(document.documentElement.scrollWidth), height: Math.round(document.documentElement.scrollHeight) }
    };
    const rootClasses = classesOf(body);

    if (rootClasses.length > 0) root.classes = rootClasses;
    if (children.length > 0) root.children = children;

    // Over the limit: the deepest nodes go first, the last of a level before the first.
    const entries: { node: FrameNode; parent: FrameNode | undefined; depth: number; order: number }[] = [];
    const collect = (node: FrameNode, parent: FrameNode | undefined, depth: number): void => {
        entries.push({ node, parent, depth, order: entries.length });
        for (const child of node.children || []) collect(child, node, depth + 1);
    };

    collect(root, undefined, 0);
    if (entries.length <= options.maxNodes) return { root };

    entries.sort((a, b) => b.depth - a.depth || b.order - a.order);
    for (const { node, parent } of entries.slice(0, entries.length - options.maxNodes)) {
        if (parent === undefined || parent.children === undefined) continue;
        parent.children = parent.children.filter((child) => child !== node);
        if (parent.children.length === 0) delete parent.children;
    }
    return { root, truncated: true };
}
