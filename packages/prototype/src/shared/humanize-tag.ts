/**
 * The words of a component's tag without its prefix, the part before the first hyphen that a project puts in front of
 * every selector: `app-candidate-detail-page` → `Candidate Detail Page`. A frame is named this way after the component
 * of its route, and the view names an area this way. `undefined` for a tag that is no custom element (no hyphen) or
 * has nothing after its prefix.
 *
 * The server and the view both import this file, so it imports nothing.
 */
export function humanizeTag(tag: string): string | undefined {
    const [, ...words] = tag.split('-');
    const named = words.filter((word) => word !== '').map((word) => word.charAt(0).toUpperCase() + word.slice(1));

    return named.length === 0 ? undefined : named.join(' ');
}
