/** The icons of the fixture library. */
export const FIXTURE_ICONS = ['add', 'remove'];

/** What an app calls among its providers, with `FIXTURE_ICONS`, for the fixture library's components to find their icons. */
export function provideFixtureIcons(icons: string[]): { provide: string; useValue: string[] }[] {
    return [{ provide: 'FIXTURE_ICONS', useValue: icons }];
}
