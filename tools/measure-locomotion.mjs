import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import * as THREE from 'three';
import fs from 'fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// paths are resolved against the project root so the script runs from anywhere
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const asset = (p) => path.join(root, p);
import { collapseDuplicateSkeletons } from '../src/skeletonFix.js';

globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.Blob = class { constructor(){} };
globalThis.URL = { createObjectURL: () => 'blob:stub', revokeObjectURL(){} };
globalThis.document = { createElementNS: () => ({ style:{}, setAttribute(){}, addEventListener(){} }), createElement: () => ({ style:{}, getContext:()=>null }) };
const warn = console.warn; console.warn = () => {};
const load = (p) => new FBXLoader().parse(new Uint8Array(fs.readFileSync(p)).buffer, '');
const char = load(asset('public/assets/character/npc_1.fbx'));
collapseDuplicateSkeletons(char);
const clips = {
	walkLoop: load(asset('../animations/walk-2loop-379004.fbx')).animations[0],
	strollLoop: load(asset('../animations/walk-relaxed-2loop-378986.fbx')).animations[0],
	catwalkLoop: load(asset('../animations/catwalk-loop-378982.fbx')).animations[0],
};
console.warn = warn;

// model space: cm, Z-up -> ground plane is X/Y, height is Z
const mixer = new THREE.AnimationMixer(char);
const L = char.getObjectByName('CC_Base_L_Foot');
const R = char.getObjectByName('CC_Base_R_Foot');

function sample(clip, steps = 240) {
	const action = mixer.clipAction(clip);
	mixer.stopAllAction();
	action.reset().play();
	const out = [];
	for (let i = 0; i < steps; i++) {
		mixer.setTime((i / steps) * clip.duration);
		char.updateMatrixWorld(true);
		out.push({
			l: new THREE.Vector3().setFromMatrixPosition(L.matrixWorld),
			r: new THREE.Vector3().setFromMatrixPosition(R.matrixWorld),
		});
	}
	action.stop();
	return out;
}

for (const [name, clip] of Object.entries(clips)) {
	const f = sample(clip);
	const n = f.length;
	const dt = clip.duration / n;

	// separation extremes tell us how many strides the clip contains
	let crossings = 0;
	let prevSign = Math.sign(f[0].l.y - f[0].r.y);
	for (const s of f) {
		const sign = Math.sign(s.l.y - s.r.y);
		if (sign !== 0 && sign !== prevSign) { crossings++; prevSign = sign; }
	}

	// planted-foot integration: the lower foot is on the ground, and its
	// backward slide relative to the body is the distance travelled
	let dist = 0;
	for (let i = 1; i < n; i++) {
		const a = f[i - 1], b = f[i];
		const plantedPrev = a.l.z < a.r.z ? a.l : a.r;
		const plantedNow = b.l.z < b.r.z ? b.l : b.r;
		const sameFoot = (a.l.z < a.r.z) === (b.l.z < b.r.z);
		if (!sameFoot) continue;
		dist += Math.hypot(plantedNow.x - plantedPrev.x, plantedNow.y - plantedPrev.y);
	}

	let maxSep = 0;
	for (const s of f) maxSep = Math.max(maxSep, Math.hypot(s.l.x - s.r.x, s.l.y - s.r.y));

	console.log(`${name}: duration=${clip.duration.toFixed(2)}s  sign-crossings(steps)=${crossings}`);
	console.log(`   max foot separation = ${(maxSep).toFixed(1)} cm`);
	console.log(`   planted-foot integrated distance = ${(dist / 100).toFixed(2)} m  -> ${(dist / 100 / clip.duration).toFixed(2)} m/s`);
	console.log(`   stride estimate (${crossings} steps x sep) = ${(crossings * maxSep / 100 / clip.duration).toFixed(2)} m/s`);
}
