// The hero pattern of the tests and of the smoke build: a square crosses the stage in three.js, and its camera pushes in a
// little when the scene's data say so. It follows the pattern contract (lib/hero/runtime.mjs): everything the browser
// runs is a named `function` declaration that uses nothing outside its arguments, and the camera keeps z >= 1.

function squareAt(t, consts) {
    const p = Math.min(Math.max(t / consts.SPAN, 0), 1);
    return { x: consts.FROM_X + (consts.TO_X - consts.FROM_X) * p, y: 540 };
}

function dummyCamera(t, data, consts) {
    return data.moves ? { cx: 960 + consts.DRIFT * t, cy: 540, z: 1 + consts.PUSH * t } : { cx: 960, cy: 540, z: 1 };
}

async function dummyScene(THREE, canvas, data, consts) {
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true });
    renderer.setSize(1920, 1080, false);
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    // the stage in px, y up, its centre at the origin
    const view = new THREE.OrthographicCamera(-960, 960, 540, -540, -1, 1);
    const square = new THREE.Mesh(new THREE.PlaneGeometry(consts.SIZE, consts.SIZE), new THREE.MeshBasicMaterial({ color: 0x078bfa }));
    scene.add(square);
    return {
        draw(t) {
            const at = squareAt(t, consts);
            square.position.set(at.x - 960, 540 - at.y, 0);
            const cam = dummyCamera(t, data, consts);
            view.position.set(cam.cx - 960, 540 - cam.cy, 0);
            view.zoom = cam.z;
            view.updateProjectionMatrix();
            renderer.render(scene, view);
        }
    };
}

export const dummy = {
    name: 'dummy',
    consts: { SIZE: 360, SPAN: 4, FROM_X: 560, TO_X: 1360, DRIFT: 40, PUSH: 0.02 },
    pure: [squareAt, dummyCamera],
    scene: dummyScene,
    shots: (spec) => spec.shots ?? [],
    data: (spec, ctx) => ({ moves: spec.moves ?? false, shots: (spec.shots ?? []).map((ref) => ctx.shot(ref).url) }),
    camera: dummyCamera
};
