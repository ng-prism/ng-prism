/** A local `@Showcase`, as in the scanner's fixtures: the scanner reads the decorator by name, not by import. */
export interface ShowcaseConfig {
    title: string;
    description?: string;
    category?: string;
    variants?: { name: string; inputs?: Record<string, unknown> }[];
}

export function Showcase(config: ShowcaseConfig): ClassDecorator {
    return () => {};
}
