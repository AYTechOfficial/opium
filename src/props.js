import {
	BoxGeometry,
	Group,
	Mesh,
	MeshStandardMaterial,
	Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { POND, WATER_LEVEL } from './terrain.js';

/**
 * A park bench whose seat height is derived from the sit-talk animation, so she
 * lands on it instead of hovering or sinking. Returns the bench plus the anchor
 * the character snaps to.
 */
export function buildBench(terrain, { seatHeight = 0.45 } = {}) {
	const group = new Group();
	group.name = 'bench';

	const seatDepth = 0.52;
	const width = 1.9;
	const slatGap = 0.035;
	const woodParts = [];
	const metalParts = [];

	// seat slats
	for (let i = 0; i < 4; i++) {
		const slat = new BoxGeometry(width, 0.045, (seatDepth - slatGap * 3) / 4);
		slat.translate(0, seatHeight, -seatDepth / 2 + i * (seatDepth / 4) + 0.06);
		woodParts.push(slat);
	}
	// backrest slats, leaning back
	for (let i = 0; i < 3; i++) {
		const slat = new BoxGeometry(width, 0.11, 0.04);
		slat.translate(0, seatHeight + 0.22 + i * 0.16, -seatDepth / 2 - 0.06 - i * 0.055);
		woodParts.push(slat);
	}
	// armrests
	for (const side of [-1, 1]) {
		const arm = new BoxGeometry(0.07, 0.05, seatDepth * 0.9);
		arm.translate(side * (width / 2 - 0.05), seatHeight + 0.24, -0.02);
		woodParts.push(arm);
		const armPost = new BoxGeometry(0.05, 0.24, 0.05);
		armPost.translate(side * (width / 2 - 0.05), seatHeight + 0.12, seatDepth / 2 - 0.08);
		metalParts.push(armPost);
		// legs
		for (const front of [-1, 1]) {
			const leg = new BoxGeometry(0.06, seatHeight, 0.06);
			leg.translate(side * (width / 2 - 0.12), seatHeight / 2, front * (seatDepth / 2 - 0.06));
			metalParts.push(leg);
		}
		const backPost = new BoxGeometry(0.05, seatHeight + 0.62, 0.05);
		backPost.translate(side * (width / 2 - 0.12), (seatHeight + 0.62) / 2, -seatDepth / 2 - 0.1);
		metalParts.push(backPost);
	}

	const wood = new Mesh(mergeGeometries(woodParts), new MeshStandardMaterial({
		color: 0x8a5a34, roughness: 0.62, metalness: 0.02,
	}));
	const metal = new Mesh(mergeGeometries(metalParts), new MeshStandardMaterial({
		color: 0x2b2f33, roughness: 0.45, metalness: 0.7,
	}));
	for (const m of [wood, metal]) {
		m.castShadow = true;
		m.receiveShadow = true;
	}
	group.add(wood, metal);

	const spot = findBenchSpot(terrain);
	group.position.copy(spot.position);
	group.rotation.y = spot.facing;

	// She sits on the seat, a little back from its front edge, facing the same
	// way as the bench. Her forward axis is -Z, the bench's is +Z.
	const back = new Vector3(Math.sin(spot.facing), 0, Math.cos(spot.facing)).multiplyScalar(-0.09);
	group.userData.sitAnchor = {
		position: spot.position.clone().add(back),
		facing: spot.facing + Math.PI,
	};
	group.userData.lookTarget = new Vector3(POND.x, WATER_LEVEL + 1.2, POND.z);
	return group;
}

/** Walks outwards from the pond until the ground is dry, flat and clear. */
function findBenchSpot(terrain) {
	const angle = Math.PI * 0.78; // south-west shore, so the sun is across the water
	for (let radius = POND.radius * 0.9; radius < POND.radius * 1.9; radius += 0.4) {
		const x = POND.x + Math.cos(angle) * radius;
		const z = POND.z + Math.sin(angle) * radius;
		const y = terrain.heightAt(x, z);
		if (y > WATER_LEVEL + 0.55 && terrain.slopeAt(x, z) < 0.16) {
			const facing = Math.atan2(POND.x - x, POND.z - z);
			return { position: new Vector3(x, y, z), facing };
		}
	}
	const x = POND.x - POND.radius * 1.4;
	const z = POND.z;
	return {
		position: new Vector3(x, terrain.heightAt(x, z), z),
		facing: Math.atan2(POND.x - x, POND.z - z),
	};
}
