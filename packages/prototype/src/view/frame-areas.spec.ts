import type { FrameStructure } from '../shared/frame-structure.js';
import { createFrameAreas } from './frame-areas.js';

/**
 * A page whose routed component sits in a wrapper `div` that the structure drew together onto it (`n8` is in the DOM,
 * not in the structure): `main` is the component's parent in the structure.
 */
const STRUCTURE: FrameStructure = {
    root: {
        id: 'n1',
        tag: 'body',
        size: { width: 1280, height: 800 },
        children: [
            { id: 'n2', tag: 'header', landmark: 'banner', size: { width: 1280, height: 60 } },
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
                        size: { width: 1040, height: 700 },
                        children: [
                            { id: 'n43', tag: 'h1', heading: 1, size: { width: 1000, height: 40 } },
                            { id: 'n44', tag: 'section', size: { width: 1000, height: 600 } },
                            { id: 'n45', tag: 'section', size: { width: 1000, height: 600 } }
                        ]
                    }
                ]
            }
        ]
    }
};

describe('createFrameAreas', () => {
    const areas = createFrameAreas(STRUCTURE);

    it('knows the nodes of the structure, and nothing else', () => {
        expect(areas.ids).toEqual(['n1', 'n2', 'n6', 'n7', 'n42', 'n43', 'n44', 'n45']);
        expect(areas.node('n42')?.tag).toBe('app-candidates-page');
        expect(areas.node('n8')).toBeUndefined();
    });

    it('takes the parent in the structure as the larger area, not the parent in the DOM', () => {
        expect(areas.larger('n42')).toBe('n6');
        expect(areas.larger('n6')).toBe('n1');
        expect(areas.larger('n1')).toBeUndefined();
        expect(areas.larger('n8')).toBeUndefined();
    });

    it('takes the largest child in the structure as the smaller area, the first of two as large', () => {
        expect(areas.smaller('n6')).toBe('n42');
        expect(areas.smaller('n42')).toBe('n44');
        expect(areas.smaller('n1')).toBe('n6');
        expect(areas.smaller('n44')).toBeUndefined();
    });

    it('describes an area to the model by its tag and size only', () => {
        expect(areas.describe('n42')).toBe('app-candidates-page (1040×700)');
    });
});
