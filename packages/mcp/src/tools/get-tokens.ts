import type { CatalogToken, CatalogTokenKind } from '@ng-prism/core/catalog';
import type { DiscoveredCatalog } from '../discovery/find-catalogs.js';
import { catalogsOfLibrary, isToolError, queryTerms, type ToolError } from './entries.js';

/** How many tokens `get_tokens` returns when it is not given a limit. */
export const DEFAULT_TOKEN_LIMIT = 100;

/** The most tokens `get_tokens` returns. */
export const MAX_TOKEN_LIMIT = 500;

/** A token of a catalog, with the library it belongs to. */
export interface TokenHit extends CatalogToken {
    library: string;
}

export interface TokensResult {
    /** In the order of the catalogs and, in a catalog, of its `tokens`. */
    tokens: TokenHit[];
    /** How many tokens matched, which may be more than `tokens` holds. */
    total: number;
}

/** A token the query matches, with where it matched and how much that counts. */
export interface TokenMatch {
    token: TokenHit;
    /** Where the query was found: `name`, `value` or `description`, e.g. `name, value`. */
    label: string;
    score: number;
}

/** A place in a token the query is looked for, with how much a match there counts. */
interface Field {
    label: string;
    text: string;
    weight: number;
}

/**
 * The tokens of the libraries whose name, value and description contain every word of the query, ignoring case, and
 * that have the `kind`; all of them without a filter. A catalog without tokens has none, which is no error.
 */
export function getTokens(
    catalogs: DiscoveredCatalog[],
    { library, kind, query, limit }: { library?: string; kind?: CatalogTokenKind; query?: string; limit?: number }
): TokensResult | ToolError {
    const searched = catalogsOfLibrary(catalogs, library);

    if (isToolError(searched)) return searched;

    const terms = queryTerms(query ?? '');
    const tokens = tokensOf(searched).filter((token) => (kind === undefined || token.kind === kind) && (terms.length === 0 || matchToken(token, terms) !== undefined));

    return { tokens: tokens.slice(0, Math.min(Math.max(limit ?? DEFAULT_TOKEN_LIMIT, 1), MAX_TOKEN_LIMIT)), total: tokens.length };
}

/**
 * The tokens of the catalogs, copied, in the order the catalogs and their lists have. A catalog that has no `tokens`
 * counts as having none, and an entry that has no name or no value is skipped, so that a hand-edited catalog does not
 * crash a tool.
 */
export function tokensOf(catalogs: DiscoveredCatalog[]): TokenHit[] {
    return catalogs.flatMap(({ catalog }) => (catalog.tokens ?? []).filter(isToken).map((token) => ({ library: catalog.library.name, ...token })));
}

/** The tokens the words match, best match first, those that match equally well in the order of the catalogs. */
export function matchTokens(catalogs: DiscoveredCatalog[], terms: string[]): TokenMatch[] {
    const matches = tokensOf(catalogs).flatMap((token) => {
        const found = matchToken(token, terms);

        return found === undefined ? [] : [{ token, ...found }];
    });

    return matches.sort((a, b) => b.score - a.score);
}

/** How well the token matches, and where; `undefined` unless every term is found somewhere. */
function matchToken(token: TokenHit, terms: string[]): { label: string; score: number } | undefined {
    const fields: Field[] = [
        { label: 'name', text: token.name, weight: 3 },
        { label: 'value', text: token.value, weight: 2 },
        ...(typeof token.description === 'string' ? [{ label: 'description', text: token.description, weight: 1 }] : [])
    ];
    const labels: string[] = [];
    let score = 0;

    for (const term of terms) {
        const found = fields.filter(({ text }) => text.toLowerCase().includes(term));

        if (found.length === 0) return undefined;

        const label = found[0].label;

        if (!labels.includes(label)) labels.push(label);
        score += Math.max(...found.map(({ weight }) => weight));
    }
    return { label: labels.join(', '), score };
}

function isToken(value: unknown): value is CatalogToken {
    return typeof value === 'object' && value !== null && typeof (value as CatalogToken).name === 'string' && typeof (value as CatalogToken).value === 'string';
}
