import type { FrameNode, FrameStructure } from '../shared/frame-structure.js';

/** The share of the page, by area, that a routed component has to cover to be suggested over the routes around it. */
const MIN_SHARE = 0.25;

/** A node of the structure with how deep it is below the root. */
interface Placed {
    node: FrameNode;
    depth: number;
}

/**
 * The area of a frame that the server suggests a prototype replaces, by its id: the content of the route.
 *
 * - The node right after a router-outlet (its next sibling in the structure) is routed content. Of those, the innermost
 *   whose area is at least a quarter of the root's is taken, so that a tab inside a page does not win over the page;
 *   when none is that big, the outermost.
 * - Without routed content, the first `main` landmark.
 * - Without one, the largest child of the root; the root itself when it has none.
 *
 * Of two nodes that are equally deep, the larger is taken, and of two that are equally large the first.
 */
export function suggestArea(structure: FrameStructure): string {
    const routed = routedContent(structure.root);
    const minimum = MIN_SHARE * area(structure.root);
    const large = routed.filter(({ node }) => area(node) >= minimum);

    if (large.length > 0) return pick(large, (a, b) => b.depth - a.depth).id;
    if (routed.length > 0) return pick(routed, (a, b) => a.depth - b.depth).id;

    const main = nodes(structure.root).find(({ node }) => node.landmark === 'main');

    if (main !== undefined) return main.node.id;

    const children = (structure.root.children ?? []).map((node) => ({ node, depth: 1 }));

    return children.length === 0 ? structure.root.id : pick(children, () => 0).id;
}

/** The node of `structure` with the id `id`; `undefined` when it has none. */
export function findArea(structure: FrameStructure, id: string): FrameNode | undefined {
    return nodes(structure.root).find(({ node }) => node.id === id)?.node;
}

/** Each node that follows a router-outlet among its siblings, in document order. */
function routedContent(root: FrameNode): Placed[] {
    return nodes(root).flatMap(({ node, depth }) => {
        const children = node.children ?? [];

        return children.flatMap((child, index) => {
            const next = children[index + 1];

            return child.outlet === true && next !== undefined && next.outlet !== true ? [{ node: next, depth: depth + 1 }] : [];
        });
    });
}

/** The first of `placed` by `order`, the larger of two that it ranks the same, the earlier of two equally large. */
function pick(placed: Placed[], order: (a: Placed, b: Placed) => number): FrameNode {
    return [...placed].sort((a, b) => order(a, b) || area(b.node) - area(a.node))[0].node;
}

/** `root` and every node below it, in document order, with their depth. */
function nodes(root: FrameNode, depth = 0): Placed[] {
    return [{ node: root, depth }, ...(root.children ?? []).flatMap((child) => nodes(child, depth + 1))];
}

function area({ size }: FrameNode): number {
    return size.width * size.height;
}
