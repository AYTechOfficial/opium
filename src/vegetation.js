import {
	BufferAttribute,
	BufferGeometry,
	Color,
	CylinderGeometry,
	DoubleSide,
	Float32BufferAttribute,
	Group,
	InstancedMesh,
	Matrix4,
	Mesh,
	MeshStandardMaterial,
	PlaneGeometry,
	Quaternion,
	SRGBColorSpace,
	Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WATER_LEVEL } from './terrain.js';

const UP = new Vector3(0, 1, 0);

/**
 * Wind shared by grass, foliage and reeds: one uniform object updated per frame
 * so everything sways to the same gust.
 */
export const wind = {
	time: { value: 0 },
	strength: { value: 1 },
	direction: { value: new Vector3(0.82, 0, 0.57) },
};

/**
 * Injects gust displacement into any standard material. `aHeight` (0 at the
 * root, 1 at the tip) decides how much a vertex is allowed to move, and the
 * instance's world position offsets the phase so nothing sways in lockstep.
 */
export function applyWind(material, { amplitude = 0.35, frequency = 1.5, gust = 0.35 } = {}) {
	material.onBeforeCompile = (shader) => {
		shader.uniforms.uTime = wind.time;
		shader.uniforms.uWind = wind.strength;
		shader.uniforms.uWindDir = wind.direction;
		shader.uniforms.uAmplitude = { value: amplitude };
		shader.uniforms.uFrequency = { value: frequency };
		shader.uniforms.uGust = { value: gust };
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', `#include <common>
				attribute float aHeight;
				attribute float aPhase;
				varying float vHeight;
				uniform float uTime;
				uniform float uWind;
				uniform vec3 uWindDir;
				uniform float uAmplitude;
				uniform float uFrequency;
				uniform float uGust;`)
			.replace('#include <begin_vertex>', `#include <begin_vertex>
				vHeight = aHeight;
				#ifdef USE_INSTANCING
					vec3 instanceOrigin = instanceMatrix[3].xyz;
				#else
					vec3 instanceOrigin = vec3(0.0);
				#endif
				float phase = instanceOrigin.x * 0.42 + instanceOrigin.z * 0.31 + aPhase;
				float bend = aHeight * aHeight;
				float sway = sin(uTime * uFrequency + phase)
					+ 0.45 * sin(uTime * uFrequency * 2.7 + phase * 1.9);
				float gustWave = 0.5 + 0.5 * sin(uTime * 0.35 + instanceOrigin.x * 0.03 + instanceOrigin.z * 0.02);
				float amount = uAmplitude * uWind * bend * (1.0 - uGust + uGust * gustWave * 2.0);
				transformed.xz += uWindDir.xz * sway * amount;
				transformed.y -= abs(sway) * amount * 0.25;`);
	};
	return material;
}

/**
 * A single curved, tapered blade. Geometry rather than an alpha-tested quad, so
 * the silhouette stays crisp and there is nothing to sort.
 */
function bladeGeometry({ segments = 5, width = 0.055, bend = 0.32, height = 1 } = {}) {
	const positions = [];
	const normals = [];
	const heights = [];
	const indices = [];

	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const halfWidth = (width * 0.5) * (1 - t) ** 0.65;
		const y = t * height;
		const z = bend * t * t;
		positions.push(-halfWidth, y, z, halfWidth, y, z);
		normals.push(0, 0.35, 1, 0, 0.35, 1);
		heights.push(t, t);
	}
	for (let i = 0; i < segments; i++) {
		const a = i * 2;
		indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
	}

	const geo = new BufferGeometry();
	geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
	geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
	geo.setAttribute('aHeight', new Float32BufferAttribute(heights, 1));
	geo.setAttribute('aPhase', new Float32BufferAttribute(heights.map(() => 0), 1));
	// vertexColors is on so instanceColor reaches the fragment shader; without a
	// white base colour attribute the shader would multiply by black.
	geo.setAttribute('color', new Float32BufferAttribute(heights.flatMap(() => [1, 1, 1]), 3));
	geo.setIndex(indices);
	geo.computeVertexNormals();
	return geo;
}

/** Several blades merged into one clump, so each instance is a tuft. */
function clumpGeometry(count, opts) {
	const parts = [];
	for (let i = 0; i < count; i++) {
		const blade = bladeGeometry({
			...opts,
			bend: opts.bend * (0.5 + Math.random()),
			height: opts.height * (0.62 + Math.random() * 0.6),
		});
		const m = new Matrix4()
			.makeRotationY(Math.random() * Math.PI * 2)
			.setPosition((Math.random() - 0.5) * 0.22, 0, (Math.random() - 0.5) * 0.22);
		blade.applyMatrix4(m);
		parts.push(blade);
	}
	return mergeGeometries(parts);
}

/**
 * Grass on a jittered grid that re-centres on the player. Cells derive their
 * position from the cell index, so a tuft keeps its world position between
 * refreshes and nothing crawls as you walk.
 */
export class GrassField {
	constructor(terrain, quality, seed = 7) {
		this.terrain = terrain;
		this.radius = quality.grass.radius;
		this.cell = quality.grass.cell;
		this.noise = terrain.noise;
		this.centre = new Vector3(Infinity, 0, Infinity);

		const geo = clumpGeometry(7, { height: 0.34, width: 0.042, bend: 0.24, segments: 4 });
		const material = applyWind(new MeshStandardMaterial({
			color: 0xffffff,
			vertexColors: true,   // instanceColor only reaches the shader with this on
			roughness: 0.9,
			metalness: 0,
			envMapIntensity: 0.18,
			side: DoubleSide,
		}), { amplitude: 0.16, frequency: 1.7, gust: 0.45 });

		const capacity = Math.ceil((2 * this.radius / this.cell + 2) ** 2);
		this.mesh = new InstancedMesh(geo, material, capacity);
		this.mesh.name = 'grass';
		this.mesh.frustumCulled = false;
		this.mesh.castShadow = quality.grass.shadows;
		this.mesh.receiveShadow = true;
		this.mesh.instanceMatrix.setUsage(35048); // DynamicDrawUsage
		this._m4 = new Matrix4();
		this._q = new Quaternion();
		this._pos = new Vector3();
		this._scale = new Vector3();
		this._colour = new Color();
	}

	update(position) {
		if (this.centre.distanceTo(position) < this.cell * 6) return;
		this.centre.copy(position);

		const { cell, radius, noise, terrain } = this;
		const ci = Math.round(position.x / cell);
		const cj = Math.round(position.z / cell);
		const span = Math.ceil(radius / cell);
		const capacity = this.mesh.instanceMatrix.count;
		let n = 0;

		for (let i = ci - span; i <= ci + span && n < capacity; i++) {
			for (let j = cj - span; j <= cj + span && n < capacity; j++) {
				const x = (i + noise.hash(i, j) - 0.5) * cell;
				const z = (j + noise.hash(j, i) - 0.5) * cell;
				const dist2 = (x - position.x) ** 2 + (z - position.z) ** 2;
				if (dist2 > radius * radius) continue;

				const y = terrain.heightAt(x, z);
				if (y < WATER_LEVEL + 0.25 || y > 62) continue;
				if (terrain.slopeAt(x, z) > 0.55) continue;
				const density = noise.fbm(x * 0.035, z * 0.035, 2);
				if (noise.hash(i + 7, j - 3) > 0.35 + density * 0.75) continue;

				this._q.setFromAxisAngle(UP, noise.hash(i * 3, j * 5) * Math.PI * 2);
				const s = 0.7 + noise.hash(i - 11, j + 13) * 0.55;
				const tall = 0.85 + density * 0.55;
				this._m4.compose(this._pos.set(x, y - 0.02, z), this._q, this._scale.set(s, s * tall, s));
				this.mesh.setMatrixAt(n, this._m4);

				// sRGB values: setRGB defaults to the linear working space, where
				// 0.5 is already a very bright green.
				const dry = noise.fbm(x * 0.02 + 5, z * 0.02 - 2, 2);
				this._colour.setRGB(
					0.26 + dry * 0.20,
					0.38 + density * 0.16,
					0.14 + dry * 0.08,
					SRGBColorSpace,
				);
				this.mesh.setColorAt(n, this._colour);
				n++;
			}
		}

		this.mesh.count = n;
		this.mesh.instanceMatrix.needsUpdate = true;
		if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
	}
}

/** Tags a geometry with the attributes the wind shader expects. */
function tagForWind(geo, totalHeight, phase = 0, fromY = 0) {
	const pos = geo.attributes.position;
	const heights = new Float32Array(pos.count);
	const phases = new Float32Array(pos.count);
	for (let i = 0; i < pos.count; i++) {
		heights[i] = Math.max(0, Math.min(1, (pos.getY(i) - fromY) / Math.max(0.001, totalHeight - fromY)));
		phases[i] = phase;
	}
	geo.setAttribute('aHeight', new BufferAttribute(heights, 1));
	geo.setAttribute('aPhase', new BufferAttribute(phases, 1));
	return geo;
}

/**
 * One tree as two geometries: woody parts for the bark material and leaf cards
 * for the alpha-tested canopy. Kept separate so many trees can share them
 * through two InstancedMeshes.
 */
function buildTreeModel(species, rand) {
	const height = species.height * (0.85 + rand() * 0.3);
	const trunkTop = height * species.crownStart;

	const wood = [];
	const trunk = new CylinderGeometry(species.trunkTop, species.trunkBase, trunkTop, 9, 4, true);
	trunk.translate(0, trunkTop / 2, 0);
	trunk.rotateZ((rand() - 0.5) * 0.06);
	wood.push(trunk);

	for (let i = 0; i < species.branches; i++) {
		const t = 0.55 + (i / species.branches) * 0.4;
		const len = height * (0.18 + rand() * 0.16);
		const branch = new CylinderGeometry(species.trunkTop * 0.35, species.trunkTop * 0.8, len, 6, 1, true);
		branch.translate(0, len / 2, 0);
		branch.rotateZ((rand() * 0.5 + 0.35) * (i % 2 ? 1 : -1));
		branch.rotateY(rand() * Math.PI * 2);
		branch.translate(0, trunkTop * t, 0);
		wood.push(branch);
	}

	const foliage = [];
	for (let i = 0; i < species.cards; i++) {
		const size = species.cardSize * (0.7 + rand() * 0.6);
		const card = new PlaneGeometry(size, size);
		const radius = species.crownRadius * (0.25 + rand() * 0.75);
		const angle = (i / species.cards) * Math.PI * 2 + rand();
		const y = trunkTop + (rand() ** 0.7) * (height - trunkTop) * 0.9;
		card.rotateY(angle + Math.PI / 2);
		card.rotateX((rand() - 0.5) * 0.9);
		card.translate(Math.cos(angle) * radius, y - size * 0.12, Math.sin(angle) * radius);
		tagForWind(card, height, rand() * 6.283, trunkTop * 0.4);
		foliage.push(card);
	}

	return {
		wood: tagForWind(mergeGeometries(wood), height * 1.6, 0),
		foliage: mergeGeometries(foliage),
		height,
	};
}

const SPECIES = [
	{ name: 'oak', height: 12, crownStart: 0.34, crownRadius: 3.6, cards: 20, cardSize: 6.0, trunkBase: 0.42, trunkTop: 0.18, branches: 5, tint: 0xc8e0ac },
	{ name: 'birch', height: 15, crownStart: 0.45, crownRadius: 2.8, cards: 17, cardSize: 5.0, trunkBase: 0.24, trunkTop: 0.11, branches: 4, tint: 0xdcf0bc },
	{ name: 'pine', height: 18, crownStart: 0.32, crownRadius: 2.6, cards: 22, cardSize: 4.6, trunkBase: 0.34, trunkTop: 0.1, branches: 6, tint: 0x86ab74 },
];

/**
 * Scatters trees over walkable ground. Each species gets one trunk mesh and one
 * canopy mesh, both instanced, and both driven by the shared wind uniforms.
 * Returns the trunk footprints so the player can collide with them.
 */
export function buildForest(terrain, textures, quality, { clearings = [], spacing = 7 } = {}) {
	const group = new Group();
	group.name = 'forest';
	const obstacles = [];
	const rand = mulberry32(4242);

	const perSpecies = Math.ceil(quality.treeCount / SPECIES.length);
	const m4 = new Matrix4();
	const q = new Quaternion();
	const pos = new Vector3();
	const scale = new Vector3();

	for (const species of SPECIES) {
		const model = buildTreeModel(species, rand);

		const barkMaterial = applyWind(new MeshStandardMaterial({
			map: textures.bark,
			normalMap: textures.barkNormal,
			roughnessMap: textures.barkRoughness,
			roughness: 1,
			metalness: 0,
			envMapIntensity: 0.3,
		}), { amplitude: 0.06, frequency: 0.9, gust: 0.5 });

		const leafMaterial = applyWind(new MeshStandardMaterial({
			map: textures.leaves,
			alphaTest: 0.5,
			color: species.tint,
			roughness: 0.78,
			metalness: 0,
			envMapIntensity: 0.25,
			side: DoubleSide,
		}), { amplitude: 0.5, frequency: 1.25, gust: 0.55 });

		const trunks = new InstancedMesh(model.wood, barkMaterial, perSpecies);
		const canopies = new InstancedMesh(model.foliage, leafMaterial, perSpecies);
		trunks.castShadow = canopies.castShadow = true;
		trunks.receiveShadow = canopies.receiveShadow = true;

		let placed = 0;
		for (let attempt = 0; placed < perSpecies && attempt < perSpecies * 40; attempt++) {
			const x = (rand() * 2 - 1) * 235;
			const z = (rand() * 2 - 1) * 235;
			const y = terrain.heightAt(x, z);
			if (y < WATER_LEVEL + 1.1 || y > 58) continue;
			if (terrain.slopeAt(x, z) > 0.42) continue;
			if (clearings.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue;
			// no clumping: trees need room from every trunk already placed
			if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < spacing)) continue;

			const s = 0.8 + rand() * 0.55;
			q.setFromAxisAngle(UP, rand() * Math.PI * 2);
			m4.compose(pos.set(x, y - 0.1, z), q, scale.set(s, s, s));
			trunks.setMatrixAt(placed, m4);
			canopies.setMatrixAt(placed, m4);
			obstacles.push({ x, z, r: species.trunkBase * s * 2.2 });
			placed++;
		}
		trunks.count = canopies.count = placed;
		group.add(trunks, canopies);
	}

	group.userData.obstacles = obstacles;
	return group;
}

/** Reeds and cattails hugging the waterline. */
export function buildReeds(terrain, quality) {
	const rand = mulberry32(909);
	const geo = clumpGeometry(5, { height: 1.0, width: 0.035, bend: 0.35, segments: 6 });
	const material = applyWind(new MeshStandardMaterial({
		color: 0xffffff,
		vertexColors: true,
		roughness: 0.88,
		envMapIntensity: 0.18,
		side: DoubleSide,
	}), { amplitude: 0.3, frequency: 1.35, gust: 0.5 });

	const mesh = new InstancedMesh(geo, material, quality.reeds);
	mesh.name = 'reeds';
	mesh.receiveShadow = true;
	const m4 = new Matrix4();
	const q = new Quaternion();
	const pos = new Vector3();
	const scale = new Vector3();
	const colour = new Color();

	let n = 0;
	for (let attempt = 0; n < quality.reeds && attempt < quality.reeds * 60; attempt++) {
		const x = (rand() * 2 - 1) * 240;
		const z = (rand() * 2 - 1) * 240;
		const y = terrain.heightAt(x, z);
		if (y > WATER_LEVEL + 0.55 || y < WATER_LEVEL - 1.1) continue;
		q.setFromAxisAngle(UP, rand() * Math.PI * 2);
		const s = 0.7 + rand() * 0.8;
		m4.compose(pos.set(x, y - 0.05, z), q, scale.set(s, s * (0.8 + rand() * 0.7), s));
		mesh.setMatrixAt(n, m4);
		colour.setRGB(0.30 + rand() * 0.14, 0.40 + rand() * 0.14, 0.16 + rand() * 0.08, SRGBColorSpace);
		mesh.setColorAt(n, colour);
		n++;
	}
	mesh.count = n;
	mesh.instanceMatrix.needsUpdate = true;
	if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
	return mesh;
}

/** Small deterministic PRNG so the world is identical every run. */
function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
