import type { DiscoveredCatalog } from '../discovery/find-catalogs.js';
import { type Candidate, candidateOf, catalogsOfLibrary, entriesOf, type Entry, isToolError, queryTerms, type ToolError } from './entries.js';
import { matchTokens, type TokenHit } from './get-tokens.js';

/** How many hits `search` returns when it is not given a limit. */
export const DEFAULT_SEARCH_LIMIT = 20;

/** The most hits `search` returns. */
export const MAX_SEARCH_LIMIT = 50;

/** The most token hits `search` adds: `get_tokens` lists the rest. */
export const MAX_TOKEN_HITS = 10;

/** How much a term that is a whole name (class, title, selector) adds to the rank of an entry, over one that only contains it. */
const EXACT_BONUS = 3;

export interface SearchHit extends Candidate {
    /** Where the query was found, e.g. `class`, `tag form` or `input icon: value check_m`. */
    match: string;
}

/** A design token the query matched, with what a style needs to use it; `get_tokens` has the rest. */
export type SearchTokenHit = Pick<TokenHit, 'library' | 'name' | 'usage' | 'value' | 'kind'> & {
    /** Where the query was found: `name`, `value` or `description`, e.g. `name, value`. */
    match: string;
};

export interface SearchResult {
    /** The best match first. */
    hits: SearchHit[];
    /** How many entries matched, which may be more than `hits` holds. */
    total: number;
    /** The design tokens that match, best first, at most {@link MAX_TOKEN_HITS}. Absent when none does. */
    tokens?: SearchTokenHit[];
}

/** A place in an entry the query is looked for, with how much a match there counts. */
interface Field {
    label: string;
    text: string;
    weight: number;
}

/**
 * The entries whose title, class, selector, description, tags, category or values of union inputs contain every word
 * of the query, ignoring case; a match on a name ranks above one in a description. The design tokens whose name, value
 * or description contain every word come with them, as `tokens`.
 */
export function search(catalogs: DiscoveredCatalog[], { query, library, limit }: { query: string; library?: string; limit?: number }): SearchResult | ToolError {
    const terms = queryTerms(query);

    if (terms.length === 0) return { error: 'The query is empty. Give a word to look for: a name, a selector, a tag or the value of an input.' };

    const searched = catalogsOfLibrary(catalogs, library);

    if (isToolError(searched)) return searched;

    const ranked = entriesOf(searched).flatMap((entry) => {
        const found = match(entry, terms);

        return found === undefined ? [] : [{ entry, ...found }];
    });

    ranked.sort((a, b) => b.score - a.score || a.entry.library.localeCompare(b.entry.library) || a.entry.className.localeCompare(b.entry.className));

    const hits = ranked
        .slice(0, Math.min(Math.max(limit ?? DEFAULT_SEARCH_LIMIT, 1), MAX_SEARCH_LIMIT))
        .map(({ entry, label }) => ({ ...candidateOf(entry), match: label }));

    const tokens = matchTokens(searched, terms)
        .slice(0, MAX_TOKEN_HITS)
        .map(({ token, label }) => ({ library: token.library, name: token.name, usage: token.usage, value: token.value, kind: token.kind, match: label }));

    return { hits, total: ranked.length, ...(tokens.length > 0 && { tokens }) };
}

/** How well the entry matches, and where; `undefined` unless every term is found somewhere. */
function match(entry: Entry, terms: string[]): { score: number; label: string } | undefined {
    const fields = fieldsOf(entry);
    const names = [entry.className, entry.title, entry.pipeName, ...(entry.selector?.split(',') ?? [])].flatMap((name) =>
        name === undefined ? [] : [name.trim().toLowerCase()]
    );
    const labels: string[] = [];
    let score = 0;

    for (const term of terms) {
        const found = fields.filter(({ text }) => text.toLowerCase().includes(term));

        if (found.length === 0) return undefined;

        const label = found[0].label;

        if (!labels.includes(label)) labels.push(label);
        score += Math.max(...found.map(({ weight }) => weight)) + (names.includes(term) ? EXACT_BONUS : 0);
    }
    return { score, label: labels.join(', ') };
}

/** The places of an entry to look in, the ones that count most first, so that the first one a term is found in names it. */
function fieldsOf(entry: Entry): Field[] {
    return [
        { label: 'class', text: entry.className, weight: 5 },
        ...(entry.selector !== undefined ? [{ label: 'selector', text: entry.selector, weight: 5 }] : []),
        ...(entry.pipeName !== undefined ? [{ label: 'pipe name', text: entry.pipeName, weight: 5 }] : []),
        { label: 'title', text: entry.title, weight: 4 },
        ...entry.tags.map((tag) => ({ label: `tag ${tag}`, text: tag, weight: 3 })),
        ...(entry.category !== undefined ? [{ label: 'category', text: entry.category, weight: 2 }] : []),
        ...entry.inputs.flatMap((input) =>
            (input.values ?? []).map((value) => ({ label: `input ${input.alias ?? input.name}: value ${value}`, text: value, weight: 2 }))
        ),
        ...(entry.description !== undefined ? [{ label: 'description', text: entry.description, weight: 1 }] : [])
    ];
}
