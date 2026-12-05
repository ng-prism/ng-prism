// The material of a hero scene: shots of the styleguide. lift.mjs writes one PNG per shot into the lift dir of a build (its
// `shot` step, `shot-<name>.png`, at the lift's `scale`); the build copies the ones a scene's pattern names into the project
// under the scene (`assets/hero/<id>/<name>.png`). A film calls a shot 'build/name'. Both sides ask this file where it lives.
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The size of the PNG `file`, from its header (the signature, then the IHDR chunk, whose first two numbers are the width and the
 * height): { w, h }. A file that is no PNG, or is not there, is refused.
 */
export function pngSize(file) {
    const head = Buffer.alloc(24);
    const fd = openSync(file, 'r');
    try {
        readSync(fd, head, 0, 24, 0);
    } finally {
        closeSync(fd);
    }
    if (head.readUInt32BE(0) !== 0x89504e47 || head.readUInt32BE(4) !== 0x0d0a1a0a || head.toString('latin1', 12, 16) !== 'IHDR') throw new Error('not a PNG');
    return { w: head.readUInt32BE(16), h: head.readUInt32BE(20) };
}

/** The file a lift's `shot` step writes for a shot called `name`. */
export const shotFile = (name) => `shot-${name}.png`;

// a name is a file name: no folders, no spaces
const NAME = /^[A-Za-z0-9][\w.-]*$/;

/** A lift config's `shot` step, `{ shot: <name>, clip?: <selector> }`, checked: { name, clip, file }. */
export function parseShot(step) {
    const { shot: name, clip } = step;
    if (typeof name !== 'string' || !NAME.test(name)) throw new Error(`shot step: '${name}' is no name for a shot (letters, digits, - _ . and no folder)`);
    if (clip !== undefined && (typeof clip !== 'string' || !clip.trim())) throw new Error(`shot step '${name}': clip must be a CSS selector`);
    return { name, clip, file: shotFile(name) };
}

/** A lift config's `scale`: the pixel ratio the lift runs at, 1 unless it says more. */
export function parseScale(config) {
    const scale = config.scale ?? 1;
    if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0)
        throw new Error(`scale must be a number above 0 (the pixel ratio of the lift), got ${String(config.scale)}`);
    return scale;
}

/** A film's shot 'build/name' as a scene `id` uses it: where its file is in the lift dir, and where it goes in the project. */
export function shotOf(id, ref, liftDir) {
    const m = /^([^/]+)\/([^/]+)$/.exec(ref);
    if (!m) throw new Error(`scene '${id}': shot '${ref}' is not 'build/name'`);
    const [, build, name] = m;
    return { ref, build, name, file: join(liftDir(build), shotFile(name)), url: `assets/hero/${id}/${name}.png` };
}

/**
 * The shots a scene's pattern names (`pattern.shots(spec)`), each once. Two builds cannot lend the same name: both would
 * be the same file in the project.
 */
export function heroShots(pattern, spec, liftDir) {
    const byUrl = new Map();
    for (const ref of pattern.shots(spec)) {
        const shot = shotOf(spec.id, ref, liftDir);
        const taken = byUrl.get(shot.url);
        if (taken && taken.ref !== ref)
            throw new Error(`scene '${spec.id}': shots '${taken.ref}' and '${ref}' would both be ${shot.url}: give one of them another name in its lift`);
        byUrl.set(shot.url, taken ?? shot);
    }
    return [...byUrl.values()];
}

/**
 * What a pattern's `data` is handed as its `ctx`: `shot(ref)` gives a shot of scene `id` that the pattern's `shots(spec)` named
 * (`declared`, `heroShots`'s), the file and the url it has in the project. The build and the sketch copy only the named ones,
 * so a ref the pattern did not name would be a picture the page asks for and does not have: it is refused here, with the scene
 * and the ref, instead of being a 404 at render.
 */
export function shotCtx(id, declared) {
    return {
        shot: (ref) => {
            const shot = declared.find((s) => s.ref === ref);
            if (!shot)
                throw new Error(
                    `scene '${id}': its data asked for shot '${ref}', which its pattern's shots(spec) did not name (it ${declared.length ? `names ${declared.map((s) => `'${s.ref}'`).join(', ')}` : 'names no shot'}): only the named ones are copied into the project, so add it to shots(spec)`
                );
            return shot;
        }
    };
}

/** The shots of scene `id` that are not in their lift dir, as the messages that name them. */
export const missingShots = (id, shots, exists = existsSync) =>
    shots.filter((s) => !exists(s.file)).map((s) => `scene '${id}': no shot '${s.ref}' (lift it with a "shot" step)`);
