/** `data-prism-mock="ApplicationCardComponent"`, with the value in double, single or no quotes. A binding (`[attr.data-prism-mock]`) is not one: no `.` or `[` may stand in front. */
const MOCK_ATTRIBUTE = /(?<=\s)data-prism-mock\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

/**
 * The classes that the template stands in for: the values of its `data-prism-mock` attributes, each once, in the order
 * they appear. A prototype marks the root element of an app component it may not import, and rebuilds, with this
 * attribute (`data-prism-mock="<Class>"`).
 */
export function findMocks(template: string): string[] {
    const mocks = new Set<string>();

    for (const match of template.matchAll(MOCK_ATTRIBUTE)) {
        const name = (match[1] ?? match[2] ?? match[3]).trim();

        if (name !== '') mocks.add(name);
    }
    return [...mocks];
}
