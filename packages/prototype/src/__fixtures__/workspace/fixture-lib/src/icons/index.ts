import { Component, type EnvironmentProviders, inject, InjectionToken, input, makeEnvironmentProviders } from '@angular/core';
import { FIXTURE_SHARED } from 'fixture-shared';

/** The icon set an app passes to {@link provideFixtureIcons}. */
export const FIXTURE_ICONS: Record<string, string> = { star: '★', heart: '♥' };

const ICON_SET = new InjectionToken<Record<string, string>>('ICON_SET');

/** The setup the library's catalog names: without it, `lib-icon` throws. */
export function provideFixtureIcons(set: Record<string, string>): EnvironmentProviders {
    return makeEnvironmentProviders([{ provide: ICON_SET, useValue: set }]);
}

/** An icon that needs the app-level setup, as an icon of a real library does. */
@Component({
    selector: 'lib-icon',
    template: '<span [attr.data-shared]="shared">{{ glyph }}</span>'
})
export class IconComponent {
    readonly name = input('star');
    protected readonly shared = inject(FIXTURE_SHARED);
    private readonly set = inject(ICON_SET, { optional: true });

    constructor() {
        if (this.set === null) throw new Error('lib-icon needs provideFixtureIcons(FIXTURE_ICONS) among the providers of the app.');
    }

    protected get glyph(): string {
        return this.set?.[this.name()] ?? '';
    }
}
