import {
	BufferAttribute,
	Color,
	Mesh,
	MeshStandardMaterial,
	PlaneGeometry,
	Vector2,
} from 'three';
import { makeNoise } from './noise.js';

export const WORLD_SIZE = 512;
export const WATER_LEVEL = 0;

// A meandering river drops out of the hills into the pond, then leaves again.
export const RIVER_PATH = [
	new Vector2(-235, -180), new Vector2(-150, -140), new Vector2(-92, -96),
	new Vector2(-54, -62), new Vector2(-20, -30), new Vector2(10, 2),
	new Vector2(34, 26), new Vector2(46, 52),
	new Vector2(60, 96), new Vector2(96, 150), new Vector2(150, 232),
];
export const POND = { x: 44, z: 44, radius: 30 };

/** Squared distance from p to the segment ab, and the parameter along it. */
function distanceToPath(x, z, path) {
	let best = Infinity;
	for (let i = 0; i < path.length - 1; i++) {
		const a = path[i];
		const b = path[i + 1];
		const abx = b.x - a.x;
		const abz = b.y - a.y;
		const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.y) * abz) / (abx * abx + abz * abz)));
		const dx = x - (a.x + abx * t);
		const dz = z - (a.y + abz * t);
		const d = dx * dx + dz * dz;
		if (d < best) best = d;
	}
	return Math.sqrt(best);
}

const smoothstep = (edge0, edge1, x) => {
	const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
	return t * t * (3 - 2 * t);
};

/**
 * Terrain height in metres. Rolling meadow in the middle, mountains around the
 * rim, a river carved down to the pond basin. Only the river and pond sit below
 * WATER_LEVEL, so one water plane covers exactly the wet parts.
 */
export function makeTerrain(seed = 20260820) {
	const noise = makeNoise(seed);

	const heightAt = (x, z) => {
		const s = 1 / 190;
		const meadow = (noise.fbm(x * s + 40, z * s + 17, 4) - 0.5) * 13;
		const detail = (noise.fbm(x * 0.045 + 3, z * 0.045 + 9, 3) - 0.5) * 1.7;

		const riverDist = distanceToPath(x, z, RIVER_PATH);
		const corridor = 1 - smoothstep(22, 95, riverDist);   // broad valley
		const channel = 1 - smoothstep(4.5, 15, riverDist);   // the wet channel

		// mountains ramp up towards the world edge, but part for the valley
		const fromCentre = Math.hypot(x, z);
		const mountainMask = smoothstep(150, 250, fromCentre) * (1 - corridor * 0.88);
		const ridged = 1 - Math.abs(noise.fbm(x * 0.0075 + 5, z * 0.0075 - 4, 4) - 0.5) * 2;
		const peaks = noise.fbm(x * 0.021 - 8, z * 0.021 + 6, 3);
		const mountains = mountainMask * (ridged * 0.72 + peaks * 0.28) ** 1.7 * 175;

		let h = 8 + meadow + detail + mountains;

		// the valley floor settles towards a gentle bank height
		const floor = corridor * 0.72;
		h = h * (1 - floor) + 2.6 * floor;

		// pond basin
		const pondDist = Math.hypot(x - POND.x, z - POND.z);
		const pond = 1 - smoothstep(POND.radius * 0.6, POND.radius * 1.12, pondDist);
		h = h * (1 - pond) + (WATER_LEVEL - 5 - Math.cos(pondDist * 0.16) * 0.8) * pond;

		// river bed: flat enough for a single water plane to cover it
		const bed = WATER_LEVEL - 2.4 - noise.fbm(x * 0.08, z * 0.08, 2) * 0.9;
		h = h * (1 - channel) + bed * channel;

		return h;
	};

	const isWater = (x, z) => heightAt(x, z) < WATER_LEVEL;

	/** Steepness 0..1, used for rock blending and to keep the player off cliffs. */
	const slopeAt = (x, z, e = 1.2) => {
		const hx = heightAt(x + e, z) - heightAt(x - e, z);
		const hz = heightAt(x, z + e) - heightAt(x, z - e);
		return Math.min(1, Math.hypot(hx, hz) / (2 * e) / 1.6);
	};

	return { heightAt, isWater, slopeAt, noise };
}

/**
 * Terrain mesh. A detail texture supplies close-up grain, per-vertex colour
 * supplies the large-scale variation, and a per-vertex "rockness" attribute
 * blends in the rock texture on steep ground — one extra shader injection
 * rather than a second draw pass.
 */
export function buildTerrainMesh(terrain, textures, quality) {
	const segments = quality.terrainSegments;
	const geo = new PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
	geo.rotateX(-Math.PI / 2);
	const pos = geo.attributes.position;
	for (let i = 0; i < pos.count; i++) {
		pos.setY(i, terrain.heightAt(pos.getX(i), pos.getZ(i)));
	}
	geo.computeVertexNormals();

	const colours = new Float32Array(pos.count * 3);
	const rock = new Float32Array(pos.count);
	const c = new Color();
	const grassLow = new Color(0xb6c98c);
	const grassHigh = new Color(0xd8dfa8);
	const shore = new Color(0xe8dcbc);
	const scree = new Color(0xcfcabf);
	const snow = new Color(0xffffff);
	const normal = geo.attributes.normal;

	for (let i = 0; i < pos.count; i++) {
		const y = pos.getY(i);
		const steep = 1 - normal.getY(i);
		const tint = terrain.noise.fbm(pos.getX(i) * 0.03, pos.getZ(i) * 0.03, 2);

		c.copy(grassLow).lerp(grassHigh, tint);
		if (y < WATER_LEVEL + 1.6) c.lerp(shore, 1 - Math.max(0, y - WATER_LEVEL) / 1.6);
		if (steep > 0.22) c.lerp(scree, Math.min(1, (steep - 0.22) / 0.4));
		if (y > 74) c.lerp(snow, Math.min(1, (y - 74) / 26));

		colours[i * 3] = c.r;
		colours[i * 3 + 1] = c.g;
		colours[i * 3 + 2] = c.b;
		rock[i] = Math.min(1, Math.max(0, (steep - 0.14) / 0.3)) * (y > 70 ? 0.35 : 1);
	}
	geo.setAttribute('color', new BufferAttribute(colours, 3));
	geo.setAttribute('aRock', new BufferAttribute(rock, 1));

	const material = new MeshStandardMaterial({
		map: textures.ground,
		normalMap: textures.groundNormal,
		vertexColors: true,
		roughness: 0.95,
		metalness: 0,
		envMapIntensity: 0.35,
	});
	material.userData.rockMap = { value: textures.rock };

	material.onBeforeCompile = (shader) => {
		shader.uniforms.rockMap = material.userData.rockMap;
		shader.uniforms.detailScale = { value: 90 };
		shader.uniforms.rockScale = { value: 34 };
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', '#include <common>\nattribute float aRock;\nvarying float vRock;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = aRock;');
		shader.fragmentShader = shader.fragmentShader
			.replace('#include <common>', `#include <common>
				uniform sampler2D rockMap;
				uniform float detailScale;
				uniform float rockScale;
				varying float vRock;`)
			.replace('#include <map_fragment>', `
				vec4 groundTexel = texture2D(map, vMapUv * detailScale);
				vec4 rockTexel = texture2D(rockMap, vMapUv * rockScale);
				diffuseColor *= mix(groundTexel, rockTexel, vRock);`);
	};

	const mesh = new Mesh(geo, material);
	mesh.receiveShadow = true;
	mesh.name = 'terrain';
	return mesh;
}
