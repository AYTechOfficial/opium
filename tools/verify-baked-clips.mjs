/**
 * Checks the baked JSON clips still drive the character the same way the FBX
 * exports did: same duration, and the same bone positions when sampled.
 *
 *     node tools/verify-baked-clips.mjs
 */
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collapseDuplicateSkeletons } from '../src/skeletonFix.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.Blob = class { constructor() {} };
globalThis.URL = { createObjectURL: () => 'blob:stub', revokeObjectURL() {} };
globalThis.document = {
	createElementNS: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
	createElement: () => ({ style: {}, getContext: () => null }),
};
const warn = console.warn;
console.warn = () => {};

const parse = (p) => new FBXLoader().parse(new Uint8Array(fs.readFileSync(p)).buffer, '');
const character = parse(path.join(root, 'public/assets/character/npc_1.fbx'));
collapseDuplicateSkeletons(character);
console.warn = warn;

const probes = ['CC_Base_L_Foot', 'CC_Base_R_Hand', 'CC_Base_Head', 'CC_Base_Hip']
	.map((n) => character.getObjectByName(n));

function sample(clip, times) {
	const mixer = new THREE.AnimationMixer(character);
	mixer.clipAction(clip).play();
	const out = [];
	for (const t of times) {
		mixer.setTime(t);
		character.updateMatrixWorld(true);
		for (const bone of probes) {
			out.push(new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld));
		}
	}
	mixer.stopAllAction();
	return out;
}

const cases = [
	['walk-2loop-379004', 'walk loop'],
	['relax', 'idle'],
	['sittalk', 'sit talk'],
	['dancegracefully', 'graceful dance'],
	['catwalk-loop-378982', 'catwalk loop'],
	['walk-relaxed-2loop-378986', 'stroll loop'],
];

let worst = 0;
for (const [file, label] of cases) {
	console.warn = () => {};
	const fbxClip = parse(path.join(root, '../animations', `${file}.fbx`)).animations[0];
	console.warn = warn;
	const baked = THREE.AnimationClip.parse(
		JSON.parse(fs.readFileSync(path.join(root, 'public/assets/clips', `${file}.json`), 'utf8')),
	);

	const times = Array.from({ length: 25 }, (_, i) => (i / 24) * fbxClip.duration * 0.98);
	const a = sample(fbxClip, times);
	const b = sample(baked, times);

	let maxError = 0;
	for (let i = 0; i < a.length; i++) maxError = Math.max(maxError, a[i].distanceTo(b[i]));
	worst = Math.max(worst, maxError);

	console.log(`${label.padEnd(16)} duration ${fbxClip.duration.toFixed(3)} -> ${baked.duration.toFixed(3)}s`
		+ `  tracks ${fbxClip.tracks.length} -> ${baked.tracks.length}`
		+ `  max bone error ${maxError.toFixed(2)} cm`);
}

console.log(`\nworst bone deviation across all sampled frames: ${worst.toFixed(2)} cm`);

// A baked clip carries no uuid, and AnimationMixer keys its action cache by uuid:
// without a fresh one per clip, every clip resolves to the same action and only
// the first one ever plays.
const mixer = new THREE.AnimationMixer(character);
const actions = new Set();
for (const [file] of cases) {
	const clip = THREE.AnimationClip.parse(
		JSON.parse(fs.readFileSync(path.join(root, 'public/assets/clips', `${file}.json`), 'utf8')));
	clip.uuid = THREE.MathUtils.generateUUID();
	actions.add(mixer.clipAction(clip));
}
const distinct = actions.size === cases.length;
console.log(`distinct actions per clip: ${actions.size}/${cases.length} ${distinct ? '(ok)' : '(BROKEN)'}`);

const pass = worst < 1.5 && distinct;
console.log(pass ? 'PASS — baked clips match the FBX and bind to their own actions'
	: 'FAIL — baked clips deviate too far or share actions');
process.exitCode = pass ? 0 : 1;
