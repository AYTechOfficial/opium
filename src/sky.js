import {
	DirectionalLight,
	Fog,
	HemisphereLight,
	MathUtils,
	PMREMGenerator,
	Scene,
	Vector3,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

/**
 * Physical sky, one sun, and an environment map baked from the sky so metal and
 * water pick up real surroundings instead of a flat colour.
 */
export function buildSky(scene, renderer, quality) {
	const sky = new Sky();
	sky.scale.setScalar(20000);
	sky.name = 'sky';

	const u = sky.material.uniforms;
	u.turbidity.value = 4.2;
	u.rayleigh.value = 1.6;
	u.mieCoefficient.value = 0.006;
	u.mieDirectionalG.value = 0.82;

	const elevation = 34;
	const azimuth = 128;
	const phi = MathUtils.degToRad(90 - elevation);
	const theta = MathUtils.degToRad(azimuth);
	const sunDirection = new Vector3().setFromSphericalCoords(1, phi, theta);
	u.sunPosition.value.copy(sunDirection);

	const sun = new DirectionalLight(0xfff4e0, 2.1);
	sun.position.copy(sunDirection).multiplyScalar(120);
	sun.castShadow = true;
	sun.shadow.mapSize.setScalar(quality.shadowMap);
	sun.shadow.camera.near = 0.5;
	sun.shadow.camera.far = 400;
	const d = quality.shadowDistance;
	Object.assign(sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
	sun.shadow.bias = -0.0004;
	sun.shadow.normalBias = 0.035;
	scene.add(sun, sun.target);

	const bounce = new HemisphereLight(0xbcd7ff, 0x54603a, 0.35);
	scene.add(bounce);

	const pmrem = new PMREMGenerator(renderer);
	const skyOnly = new Scene();
	skyOnly.add(sky);
	scene.environment = pmrem.fromScene(skyOnly).texture;
	scene.environmentIntensity = 0.4;
	pmrem.dispose();
	scene.add(sky); // move it back into the world after baking

	scene.fog = new Fog(0xbcd0e4, quality.fog[0], quality.fog[1]);

	return { sky, sun, sunDirection };
}
