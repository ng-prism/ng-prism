import { describeNode, type FrameNode, type FrameStructure } from '../shared/frame-structure.js';

/**
 * The areas of a frame a designer can pick: the nodes of its structure. The view moves along them with Larger and
 * Smaller, and the server saves only one of them (`save_frame_area`). The structure draws a chain of plain wrappers
 * together onto the element at its end, so the parent of an area here is often not its parent in the DOM.
 */
export interface FrameAreas {
    /** The ids of every node, in document order: what the stage resolves the pointer to. */
    readonly ids: string[];
    node(id: string): FrameNode | undefined;
    /** The parent of the area in the structure; `undefined` for the root, or an id that is no node. */
    larger(id: string): string | undefined;
    /** The largest child of the area in the structure (the first of two as large); `undefined` when it has none. */
    smaller(id: string): string | undefined;
    /** What the model may know of an area (`describeNode`): its tag and size, `app-candidates-page (1040×700)`. Never a text of the page. */
    describe(id: string): string | undefined;
}

export function createFrameAreas(structure: FrameStructure): FrameAreas {
    const nodes = new Map<string, FrameNode>();
    const parents = new Map<string, string>();
    const visit = (node: FrameNode): void => {
        nodes.set(node.id, node);
        for (const child of node.children ?? []) {
            parents.set(child.id, node.id);
            visit(child);
        }
    };

    visit(structure.root);

    return {
        ids: [...nodes.keys()],
        node: (id) => nodes.get(id),
        larger: (id) => parents.get(id),
        smaller(id) {
            const children = nodes.get(id)?.children ?? [];

            return children.reduce<FrameNode | undefined>((largest, child) => (largest === undefined || area(child) > area(largest) ? child : largest), undefined)?.id;
        },
        describe(id) {
            const node = nodes.get(id);

            return node === undefined ? undefined : describeNode(node);
        }
    };
}

function area({ size }: FrameNode): number {
    return size.width * size.height;
}
