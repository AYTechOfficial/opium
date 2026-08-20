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
const walk = load(asset('../animations/walk-2loop-379004.fbx'));
console.warn = warn;

let before = 0; char.traverse(o => { if (o.isBone) before++; });
const res = collapseDuplicateSkeletons(char);
let after = 0; char.traverse(o => { if (o.isBone) after++; });
console.log(`bones in graph: ${before} -> ${after}   duplicate subtrees removed: ${res.collapsed}`);

const meshes = []; char.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
const canonical = char.getObjectByName('CC_Base_Hip');
console.log('all meshes bound to the surviving hierarchy:',
	meshes.every(m => m.skeleton.bones.includes(canonical)));
console.log('unique skeleton bone-name sets identical across meshes:',
	new Set(meshes.map(m => m.skeleton.bones.map(b => b.name).sort().join(','))).size === 1);

// Does the walk clip actually drive this skeleton?
const clip = walk.animations[0];
const trackNames = new Set(clip.tracks.map(t => t.name.split('.')[0]));
const skelNames = new Set(meshes[0].skeleton.bones.map(b => b.name));
const unresolved = [...trackNames].filter(n => !char.getObjectByName(n));
console.log(`clip "${clip.name}": ${trackNames.size} animated nodes, unresolved against character: ${unresolved.length}`);
console.log('clip covers skeleton bones:', [...skelNames].filter(n => trackNames.has(n)).length, '/', skelNames.size);

const mixer = new THREE.AnimationMixer(char);
const action = mixer.clipAction(clip);
action.play();

const probes = ['CC_Base_L_Foot', 'CC_Base_R_Hand', 'CC_Base_Head', 'CC_Base_Spine02'];
char.updateMatrixWorld(true);
const rest = probes.map(n => char.getObjectByName(n).matrixWorld.clone());
mixer.update(1.2);
char.updateMatrixWorld(true);
console.log('\nbone movement after 1.2s of the walk loop:');
probes.forEach((n, i) => {
	const a = new THREE.Vector3().setFromMatrixPosition(rest[i]);
	const b = new THREE.Vector3().setFromMatrixPosition(char.getObjectByName(n).matrixWorld);
	console.log(`  ${n.padEnd(20)} moved ${a.distanceTo(b).toFixed(2)} cm`);
});

// every skinned mesh must see moved bone matrices, not just one
console.log('\nper-mesh skinning matrices updated:');
for (const m of meshes) {
	m.skeleton.update();
	const sum = m.skeleton.boneMatrices.reduce((s, v) => s + Math.abs(v), 0);
	console.log(`  ${m.name.padEnd(16)} bones=${m.skeleton.bones.length} matrixChecksum=${sum.toFixed(0)}`);
}
console.log('\nembedded clip on character:', char.animations.map(a => `${a.name} (${a.duration.toFixed(2)}s)`).join(', '));
