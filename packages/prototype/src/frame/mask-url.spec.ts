import { maskUrl } from './mask-url.js';

describe('maskUrl', () => {
    it('masks ids and drops query and hash', () => {
        expect(maskUrl('https://staging.example.com/candidates/12345/profile?tab=cv#x')).toBe('https://staging.example.com/candidates/:id/profile');
    });

    it('masks uuids and long hex segments, whatever their case', () => {
        expect(maskUrl('https://app.example.com/jobs/3F2504E0-4F89-11D3-9A0C-0305E82C3301/applications/0123456789abcdef0123/edit')).toBe(
            'https://app.example.com/jobs/:id/applications/:id/edit'
        );
    });

    it('keeps words, short hex and numbers that are part of a segment', () => {
        expect(maskUrl('https://app.example.com/v2/cafe/beef12/page-3')).toBe('https://app.example.com/v2/cafe/beef12/page-3');
    });

    it('keeps the port and drops the credentials of the origin', () => {
        expect(maskUrl('http://max:secret@localhost:4200/candidates/7')).toBe('http://localhost:4200/candidates/:id');
    });

    it('keeps a trailing slash and the root', () => {
        expect(maskUrl('https://app.example.com/candidates/42/')).toBe('https://app.example.com/candidates/:id/');
        expect(maskUrl('https://app.example.com/?user=max')).toBe('https://app.example.com/');
    });

    it('gives a file url its path without a null origin', () => {
        expect(maskUrl('file:///tmp/page/123.html?x=1')).toBe('file:///tmp/page/123.html');
    });

    it('leaves nothing of what is no url', () => {
        expect(maskUrl('not a url ?name=Max')).toBe('');
    });
});
