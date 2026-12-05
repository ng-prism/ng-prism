import { humanizeTag } from './humanize-tag.js';

describe('humanizeTag', () => {
    it('makes words of a component tag without its prefix', () => {
        expect(humanizeTag('app-candidate-detail-page')).toBe('Candidate Detail Page');
        expect(humanizeTag('app-candidates-page')).toBe('Candidates Page');
        expect(humanizeTag('lib-button')).toBe('Button');
    });

    it('passes over doubled hyphens', () => {
        expect(humanizeTag('app--job--list')).toBe('Job List');
    });

    it('gives nothing for a tag that is no custom element, or that has nothing after its prefix', () => {
        expect(humanizeTag('main')).toBeUndefined();
        expect(humanizeTag('div')).toBeUndefined();
        expect(humanizeTag('app-')).toBeUndefined();
    });
});
