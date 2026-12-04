// The hero patterns a film may use, by name: the name is the `kind` of a scene that uses one. A pattern is a file of its own
// in this folder (see runtime.mjs for what a pattern is) and is added here.
import { lens } from './lens.mjs';
import { library } from './library.mjs';
import { scan } from './scan.mjs';
import { states } from './states.mjs';

export const PATTERNS = { lens, library, scan, states };
