/** A local `@Showcase`, as in the scanner's fixtures: the scanner reads the decorator by name, not by import. */
export interface ShowcaseConfig {
    title: string;
    partOf?: string;
}

export function Showcase(config: ShowcaseConfig): ClassDecorator {
    return () => {};
}
