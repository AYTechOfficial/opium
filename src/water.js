import {
	Color,
	MeshPhysicalMaterial,
	Mesh,
	PlaneGeometry,
	RepeatWrapping,
	Vector2,
} from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { WATER_LEVEL, WORLD_SIZE } from './terrain.js';

/**
 * One water plane covers the whole world at WATER_LEVEL; the terrain is only
 * carved below that line inside the pond and the river, so the plane reads as
 * exactly those bodies of water.
 *
 * 'reflective' uses three's Water, which renders a mirrored pass of the scene
 * each frame. 'simple' keeps the animated normals and the environment map but
 * skips that pass.
 */
export function buildWater(normalMap, sunDirection, quality) {
	normalMap.wrapS = normalMap.wrapT = RepeatWrapping;
	const geometry = new PlaneGeometry(WORLD_SIZE * 1.6, WORLD_SIZE * 1.6);

	if (quality.waterMode === 'reflective') {
		const water = new Water(geometry, {
			textureWidth: quality.waterReflection,
			textureHeight: quality.waterReflection,
			waterNormals: normalMap,
			sunDirection: sunDirection.clone(),
			sunColor: 0xfff1d8,
			waterColor: 0x27424a,
			distortionScale: 3.4,
			fog: true,
			alpha: 0.94,
		});
		water.rotation.x = -Math.PI / 2;
		water.position.y = WATER_LEVEL;
		water.name = 'water';
		water.userData.tick = (dt) => {
			water.material.uniforms.time.value += dt * 0.55;
		};
		return water;
	}

	const material = new MeshPhysicalMaterial({
		color: new Color(0x2b4a54),
		roughness: 0.06,
		metalness: 0.1,
		transparent: true,
		opacity: 0.9,
		normalMap,
		normalScale: new Vector2(0.35, 0.35),
		envMapIntensity: 1.4,
	});
	material.normalMap.repeat.set(24, 24);

	const water = new Mesh(geometry, material);
	water.rotation.x = -Math.PI / 2;
	water.position.y = WATER_LEVEL;
	water.name = 'water';
	water.userData.tick = (dt) => {
		material.normalMap.offset.x += dt * 0.012;
		material.normalMap.offset.y += dt * 0.008;
	};
	return water;
}
