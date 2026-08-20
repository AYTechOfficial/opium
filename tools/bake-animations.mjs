/**
 * Bakes the animation-only FBX files into compact JSON clips.
 *
 * The exports are 60 fps and carry a track per bone per channel, including scale
 * tracks that never change and position tracks that only repeat the bind offset.
 * Dropping those and halving the sample rate cuts the download by roughly six
 * times and removes the FBX parse from page load entirely.
 *
 *     node tools/bake-animations.mjs
 */
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const animDir = path.join(root, '..', 'animations');
const outDir = path.join(root, 'public', 'assets', 'clips');

globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.Blob = class { constructor() {} };
globalThis.URL = { createObjectURL: () => 'blob:stub', revokeObjectURL() {} };
globalThis.document = {
	createElementNS: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
	createElement: () => ({ style: {}, getContext: () => null }),
};

// Bones whose translation genuinely animates. Everything else only ever repeats
// its bind offset, which the character's own skeleton already provides.
const KEEP_POSITION = /^(RL_BoneRoot|CC_Base_Hip)$/;
const POSITION_EPSILON = 0.05;   // centimetres
// The exports are 60 fps. Halving that costs at most ~1 cm of bone deviation
// even on the fastest dance gesture, which tools/verify-baked-clips.mjs checks.
const TARGET_FPS = 30;
const PRECISION = 4;

const round = (v) => Number(v.toFixed(PRECISION));

function trackVaries(track) {
	const stride = track.getValueSize();
	for (let c = 0; c < stride; c++) {
		let min = Infinity;
		let max = -Infinity;
		for (let i = c; i < track.values.length; i += stride) {
			min = Math.min(min, track.values[i]);
			max = Math.max(max, track.values[i]);
		}
		if (max - min > POSITION_EPSILON) return true;
	}
	return false;
}

/** A two-key track holding the value the original never moved away from. */
function constantTrack(track, duration) {
	const stride = track.getValueSize();
	const first = Array.from(track.values.slice(0, stride), round);
	return {
		name: track.name,
		times: [0, round(duration)],
		values: [...first, ...first],
		type: track.ValueTypeName,
	};
}

/** Resample onto a fixed grid using the track's own interpolant. */
function resample(track, duration, fps) {
	const stride = track.getValueSize();
	const frames = Math.max(2, Math.round(duration * fps) + 1);
	const interpolant = track.createInterpolant();
	const times = new Array(frames);
	const values = new Array(frames * stride);
	for (let f = 0; f < frames; f++) {
		const t = (f / (frames - 1)) * duration;
		times[f] = round(t);
		const sampled = interpolant.evaluate(t);
		for (let c = 0; c < stride; c++) values[f * stride + c] = round(sampled[c]);
	}
	return { name: track.name, times, values, type: track.ValueTypeName };
}

fs.mkdirSync(outDir, { recursive: true });
const warn = console.warn;
console.warn = () => {};

const manifest = [];
let rawTotal = 0;
let bakedTotal = 0;

for (const file of fs.readdirSync(animDir).filter((f) => f.endsWith('.fbx'))) {
	const source = path.join(animDir, file);
	const bytes = fs.readFileSync(source);
	rawTotal += bytes.length;

	const group = new FBXLoader().parse(new Uint8Array(bytes).buffer, '');
	const clip = group.animations[0];
	if (!clip) {
		warn(`${file}: no animation, skipped`);
		continue;
	}

	const name = file.replace(/\.fbx$/i, '');
	const kept = [];
	let droppedScale = 0;
	let flattenedPosition = 0;
	for (const track of clip.tracks) {
		const [node, channel] = track.name.split('.');
		if (channel === 'scale') { droppedScale++; continue; }
		if (channel === 'position' && !KEEP_POSITION.test(node) && !trackVaries(track)) {
			// Not dropped outright: some exports carry slightly different rest
			// offsets from npc_1's own skeleton, and losing them shifts limbs by
			// centimetres. Two keys is enough to pin a constant.
			kept.push(constantTrack(track, clip.duration));
			flattenedPosition++;
			continue;
		}
		kept.push(resample(track, clip.duration, TARGET_FPS));
	}

	// No `fps` field: AnimationClip.parse treats times as frame numbers and
	// rescales them when fps is present, and these times are already seconds.
	const json = {
		name: clip.name,
		duration: round(clip.duration),
		bakedFps: TARGET_FPS,
		tracks: kept,
	};
	const outFile = path.join(outDir, `${name}.json`);
	fs.writeFileSync(outFile, JSON.stringify(json));
	const size = fs.statSync(outFile).size;
	bakedTotal += size;

	manifest.push({ name, clip: clip.name, duration: json.duration, tracks: kept.length });
	warn(`${name.padEnd(30)} ${clip.duration.toFixed(2)}s @${TARGET_FPS}fps  ${clip.tracks.length} -> ${kept.length} tracks`
		+ ` (dropped ${droppedScale} scale, flattened ${flattenedPosition} static position)`
		+ `  ${(bytes.length / 1e6).toFixed(1)} MB -> ${(size / 1e6).toFixed(2)} MB`);
}

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, '\t'));
console.warn = warn;
console.log(`\n${manifest.length} clips: ${(rawTotal / 1e6).toFixed(1)} MB of FBX -> `
	+ `${(bakedTotal / 1e6).toFixed(1)} MB of JSON`);
