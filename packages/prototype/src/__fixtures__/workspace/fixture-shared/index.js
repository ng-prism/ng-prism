// A package that the library and the app both import, as @angular/cdk is: plain ES module code, no Angular compilation.
import { InjectionToken } from '@angular/core';

export const FIXTURE_SHARED = new InjectionToken('FIXTURE_SHARED', { providedIn: 'root', factory: () => 'shared' });
