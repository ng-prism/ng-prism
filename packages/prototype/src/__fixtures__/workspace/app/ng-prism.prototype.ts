import { APP_TITLE } from './src/app/tokens';

// No `satisfies PrototypeConfig`: the fixture workspace has no @ng-prism/prototype installed.
export default {
    providers: [{ provide: APP_TITLE, useValue: 'Fixture' }]
};
