import type { FrameNode, FrameStructure } from '../shared/frame-structure.js';
import { findArea, suggestArea } from './suggest-area.js';

function node(id: string, tag: string, width: number, height: number, extra: Partial<FrameNode> = {}): FrameNode {
    return { id, tag, size: { width, height }, ...extra };
}

function outlet(id: string): FrameNode {
    return node(id, 'router-outlet', 0, 0, { outlet: true });
}

/**
 * Three levels of routes in a page of 1280 × 1000: the shell (the whole page), the candidates page in its `main`
 * (1000 × 900, 70 % of the page) and a tab of it (400 × 300, 9 %).
 */
const nested: FrameStructure = {
    root: node('n1', 'body', 1280, 1000, {
        children: [
            node('n2', 'app-root', 1280, 1000, {
                children: [
                    outlet('n3'),
                    node('n4', 'app-shell', 1280, 1000, {
                        children: [
                            node('n5', 'header', 1280, 64, { landmark: 'banner' }),
                            node('n10', 'main', 1280, 936, {
                                landmark: 'main',
                                children: [
                                    outlet('n11'),
                                    node('n42', 'app-candidates-page', 1000, 900, {
                                        children: [outlet('n43'), node('n44', 'app-candidate-tab', 400, 300)]
                                    })
                                ]
                            })
                        ]
                    })
                ]
            })
        ]
    })
};

describe('suggestArea', () => {
    it('suggests the routed component after the innermost outlet that is big enough', () => {
        expect(suggestArea(nested)).toBe('n42');
    });

    it('takes the outermost routed component when none is big enough', () => {
        const long: FrameStructure = {
            root: node('n1', 'body', 1280, 6000, {
                children: [
                    outlet('n2'),
                    node('n3', 'app-shell', 1280, 1000, { children: [outlet('n4'), node('n5', 'app-jobs-page', 1000, 800)] }),
                    node('n6', 'footer', 1280, 5000, { landmark: 'contentinfo' })
                ]
            })
        };

        expect(suggestArea(long)).toBe('n3');
    });

    it('passes over an outlet that nothing follows', () => {
        const empty: FrameStructure = {
            root: node('n1', 'body', 1280, 1000, {
                children: [node('n2', 'nav', 200, 1000, { landmark: 'navigation' }), node('n3', 'main', 1080, 1000, { landmark: 'main', children: [outlet('n4')] })]
            })
        };

        expect(suggestArea(empty)).toBe('n3');
    });

    it('falls back to main, then to the largest child', () => {
        const withMain: FrameStructure = {
            root: node('n1', 'body', 1280, 1000, {
                children: [node('n2', 'div', 1280, 1000, { children: [node('n3', 'aside', 300, 1000), node('n4', 'div', 980, 1000, { landmark: 'main' })] })]
            })
        };
        const withoutMain: FrameStructure = {
            root: node('n1', 'body', 1280, 1000, {
                children: [node('n2', 'header', 1280, 80), node('n3', 'section', 1280, 840), node('n4', 'footer', 1280, 80)]
            })
        };

        expect(suggestArea(withMain)).toBe('n4');
        expect(suggestArea(withoutMain)).toBe('n3');
        expect(suggestArea({ root: node('n1', 'body', 1280, 1000) })).toBe('n1');
    });
});

describe('findArea', () => {
    it('finds a node of the structure by its id', () => {
        expect(findArea(nested, 'n42')).toMatchObject({ tag: 'app-candidates-page', size: { width: 1000, height: 900 } });
        expect(findArea(nested, 'n1')?.tag).toBe('body');
        expect(findArea(nested, 'n99')).toBeUndefined();
    });
});
