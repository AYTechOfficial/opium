import {
	AnimationClip,
	AnimationMixer,
	Box3,
	Group,
	LoopOnce,
	LoopRepeat,
	MathUtils,
	Vector3,
} from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { collapseDuplicateSkeletons } from './skeletonFix.js';
import { buildMaterial, createTextureSet } from './materials.js';

const CHARACTER_URL = '/assets/character/npc_1.fbx';
const CLIPS_VERSION = 2;   // bump when tools/bake-animations.mjs output changes

/**
 * Clips baked out of the ActorCore FBX exports by tools/bake-animations.mjs:
 * same 101-bone skeleton as npc_1, minus the constant scale and bind-offset
 * position tracks, resampled to 30 fps. 69 MB of FBX becomes 16 MB of JSON and
 * there is no FBX parse on the critical path.
 *
 * The dance embedded in npc_1.fbx is ignored in favour of the standalone
 * aerobicdance clip, so every animation comes from the same place.
 */
const CLIP_URLS = {
	idle: 'relax',
	idleTalk: 'standtalk',
	pose: 'change-pose',

	walkStart: 'walk-1start-378927',
	walkLoop: 'walk-2loop-379004',
	walkEnd: 'walk-3end-378983',

	strollStart: 'walk-relaxed-1start-379003',
	strollLoop: 'walk-relaxed-2loop-378986',
	strollEnd: 'walk-relaxed-3end-378968',

	catwalkStart: 'catwalk-start-378915',
	catwalkLoop: 'catwalk-loop-378982',
	catwalkEnd: 'catwalk-end-378898',

	sitTalk: 'sittalk',
	danceAerobic: 'aerobicdance',
	danceAir: 'airdance',
	danceGraceful: 'dancegracefully',
};

export const DANCES = ['danceAerobic', 'danceAir', 'danceGraceful'];
/**
 * Gaits the locomotion state machine understands. `target` is the ground speed
 * we want in metres per second; the clip is time-scaled to reach it, and the
 * scale is capped so a clip never runs at a cadence that reads as fast-forward.
 * The source clips step at 70–94 steps per minute, well under a natural 100–110,
 * so a mild speed-up is what makes the walk look right rather than a large one.
 */
const GAITS = {
	walk: { target: 0.85 },     // player control
	stroll: { target: 0.6 },    // autonomous wandering, and other NPCs
	catwalk: { target: null },  // keep the clip's own pace
};
const MAX_TIME_SCALE = 1.6;

const CM_TO_M = 0.01;
const UP_AXIS_FIX = -Math.PI / 2;  // FBX scene is Z-up, three.js is Y-up
const FACING_FIX = Math.PI;        // after that fix she faces +Z; game forward is -Z
const ONE_SHOT = /Start$|End$|^dance|^pose$/;

export class Character {
	constructor() {
		this.root = new Group();
		this.facing = new Group();
		this.pivot = new Group();
		this.root.add(this.facing);
		this.facing.add(this.pivot);
		this.facing.rotation.y = FACING_FIX;
		this.pivot.rotation.x = UP_AXIS_FIX;
		this.pivot.scale.setScalar(CM_TO_M);

		this.clips = {};
		this.actions = {};
		this.state = 'idle';
		this.gait = null;
		this.speeds = { walk: 1.35, stroll: 0.75, catwalk: 1 };
		this.timeScales = { walk: 1, stroll: 1, catwalk: 1 };
		this.native = {};
		this.steps = {};
		this.stepLength = {};
		this.height = 1.7;
		this.seatHipHeight = 0.45;
		this.danceIndex = 0;
		this._chain = null;
	}

	async load(onProgress = () => {}) {
		const loader = new FBXLoader();
		const textures = createTextureSet(undefined, onProgress);
		const names = Object.keys(CLIP_URLS);
		const total = names.length + 1;
		let done = 0;
		const tick = (label) => onProgress(label, ++done / total);

		const loadClip = async (file) => {
			// CLIPS_VERSION defeats HTTP caching when the clips are re-baked; a
			// stale cached clip is silent and looks like broken animation timing.
			const response = await fetch(`/assets/clips/${file}.json?v=${CLIPS_VERSION}`);
			if (!response.ok) throw new Error(`clip ${file}: HTTP ${response.status}`);
			const clip = AnimationClip.parse(await response.json());
			// AnimationClip.parse copies json.uuid, and the baked files have none.
			// AnimationMixer keys its action cache by clip uuid, so leaving every
			// clip on undefined makes clipAction() hand back the same action for
			// all of them and only the first clip ever plays.
			clip.uuid = MathUtils.generateUUID();
			return clip;
		};

		const [fbx, ...clips] = await Promise.all([
			loader.loadAsync(CHARACTER_URL).then((r) => (tick('character'), r)),
			...names.map((n) => loadClip(CLIP_URLS[n]).then((c) => (tick(n), c))),
		]);

		const collapse = collapseDuplicateSkeletons(fbx);
		this.model = fbx;
		this.pivot.add(fbx);

		this.meshes = [];
		fbx.traverse((o) => {
			if (!o.isSkinnedMesh) return;
			this.meshes.push(o);
			o.castShadow = true;
			o.receiveShadow = true;
			o.frustumCulled = false; // skinned bounds go stale during animation
			const geo = o.geometry;
			if (geo.attributes.uv && !geo.attributes.uv1) {
				geo.setAttribute('uv1', geo.attributes.uv); // aoMap samples uv1
			}
			const list = Array.isArray(o.material) ? o.material : [o.material];
			const rebuilt = list.map((m) => buildMaterial(m.name, textures, m));
			o.material = Array.isArray(o.material) ? rebuilt : rebuilt[0];
			list.forEach((m) => m.dispose());
		});

		names.forEach((n, i) => {
			clips[i].name = n;
			this.clips[n] = clips[i];
		});

		this.mixer = new AnimationMixer(fbx);
		for (const [name, clip] of Object.entries(this.clips)) {
			const action = this.mixer.clipAction(clip);
			const oneShot = ONE_SHOT.test(name);
			action.setLoop(oneShot ? LoopOnce : LoopRepeat, Infinity);
			action.clampWhenFinished = oneShot;
			this.actions[name] = action;
		}
		this.mixer.addEventListener('finished', (e) => this._onFinished(e));

		this.measureGaits();
		this.height = this.measureHeight();
		this.seatHipHeight = this.measureSitHipHeight();
		this.actions.idle.play();
		this.current = this.actions.idle;

		return {
			collapse,
			materials: this.materialReport(),
			speeds: this.speeds,
			timeScales: this.timeScales,
			native: this.native,
			height: this.height,
			seatHipHeight: this.seatHipHeight,
			clips: Object.keys(this.clips),
		};
	}

	materialReport() {
		const applied = [];
		const missing = [];
		for (const mesh of this.meshes) {
			const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
			for (const m of list) (m.map ? applied : missing).push(m.name);
		}
		return { applied, missing };
	}

	measureHeight() {
		this.root.updateMatrixWorld(true);
		// Box3.setFromObject is unreliable for skinned meshes, so union the
		// geometry bounds explicitly through each mesh's world matrix.
		const box = new Box3();
		const tmp = new Box3();
		for (const mesh of this.meshes) {
			if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
			tmp.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
			box.union(tmp);
		}
		return box.max.y - box.min.y;
	}

	/**
	 * Every clip is in-place — the root bone barely moves — so ground speed has
	 * to come out of the animation or the feet skate. Count the steps in the loop
	 * (the planted foot changing over) and take the widest stance as the step
	 * length: steps x step length / duration is the speed the clip implies. That
	 * is far steadier than integrating the planted foot's slide frame by frame,
	 * which accumulates resampling jitter. The clip is then time-scaled towards
	 * the gait's target pace, capped so nothing reads as fast-forward.
	 */
	measureGaits() {
		const left = this.model.getObjectByName('CC_Base_L_Foot');
		const right = this.model.getObjectByName('CC_Base_R_Foot');
		if (!left || !right) return;

		const l = new Vector3();
		const r = new Vector3();

		for (const [gait, { target }] of Object.entries(GAITS)) {
			const clip = this.clips[`${gait}Loop`];
			if (!clip) continue;
			const action = this.mixer.clipAction(clip);
			this.mixer.stopAllAction();
			action.reset().play();

			const samples = 180;
			const hysteresis = 0.01;   // 1 cm, so noise near foot-level doesn't count
			let steps = 0;
			let stepLength = 0;
			let plantedLeft = null;
			let firstPlanted = null;
			for (let i = 0; i < samples; i++) {
				this.mixer.setTime((i / samples) * clip.duration);
				this.root.updateMatrixWorld(true);
				l.setFromMatrixPosition(left.matrixWorld);
				r.setFromMatrixPosition(right.matrixWorld);
				stepLength = Math.max(stepLength, Math.hypot(l.x - r.x, l.z - r.z));

				const difference = l.y - r.y;
				if (Math.abs(difference) > hysteresis) {
					const nowLeft = difference < 0;
					if (plantedLeft !== null && nowLeft !== plantedLeft) steps++;
					plantedLeft = nowLeft;
					if (firstPlanted === null) firstPlanted = nowLeft;
				}
			}
			// The loop is cyclic, so a changeover can fall across the seam: the
			// catwalk shows only one inside the window but takes two steps.
			if (firstPlanted !== null && plantedLeft !== firstPlanted) steps++;
			action.stop();

			const native = (steps * stepLength) / clip.duration;
			const timeScale = MathUtils.clamp((target ?? native) / Math.max(native, 0.05), 0.75, MAX_TIME_SCALE);
			this.native[gait] = native;
			this.timeScales[gait] = timeScale;
			this.speeds[gait] = native * timeScale;
			this.steps[gait] = steps;
			this.stepLength[gait] = stepLength;

			for (const suffix of ['Start', 'Loop', 'End']) {
				this.actions[gait + suffix]?.setEffectiveTimeScale(timeScale);
			}
		}

		this.restPose();
	}

	/** Hip height while seated, which sets how tall the bench needs to be. */
	measureSitHipHeight() {
		const hip = this.model.getObjectByName('CC_Base_Hip');
		const clip = this.clips.sitTalk;
		if (!hip || !clip) return 0.45;

		const action = this.mixer.clipAction(clip);
		this.mixer.stopAllAction();
		action.reset().play();
		let sum = 0;
		const samples = 40;
		const p = new Vector3();
		for (let i = 0; i < samples; i++) {
			this.mixer.setTime(clip.duration * (0.25 + 0.5 * (i / samples)));
			this.root.updateMatrixWorld(true);
			sum += p.setFromMatrixPosition(hip.matrixWorld).y - this.root.position.y;
		}
		action.stop();
		this.restPose();
		return sum / samples;
	}

	/**
	 * Ends a measurement pass. Deliberately does not call Skeleton.pose(): each
	 * mesh's skeleton omits RL_BoneRoot, so pose() rebuilds the hip's local
	 * transform against whatever the root's matrix happens to be and can leave a
	 * bogus scale behind. Nothing resets it either, because the baked clips drop
	 * the constant scale tracks. The next clip drives all 101 bones anyway.
	 */
	restPose() {
		this.mixer.stopAllAction();
		this.mixer.setTime(0);
		this.current = null;
	}

	get busy() {
		return this.state === 'dance' || this.state === 'sitting' || this.state === 'pose';
	}

	/**
	 * Request a gait: 'walk' under player control, 'stroll' when she wanders on
	 * her own or for background NPCs, 'catwalk' for the runway walk, or null to
	 * come to a stop. Gait changes while already moving cross-fade straight into
	 * the new loop; starting from rest plays the clip's own start-up.
	 */
	setGait(gait) {
		if (this.busy || gait === this.gait) return;
		const wasMoving = this.gait !== null;
		const previous = this.gait;
		this.gait = gait;

		if (gait === null) {
			this._stopSpeed = this.speeds[previous] ?? 0;
			this._chain = 'idle';
			this._play(`${previous}End`, 0.16);
			this.state = 'stopping';
			return;
		}

		if (wasMoving) {
			this._chain = null;
			this._play(`${gait}Loop`, 0.28);
		} else {
			this._chain = `${gait}Loop`;
			this._play(`${gait}Start`, 0.18);
		}
		this.state = gait;
	}

	dance() {
		if (this.state === 'dance') {   // pressing again moves to the next dance
			this.danceIndex = (this.danceIndex + 1) % DANCES.length;
		}
		this.gait = null;
		this._chain = 'idle';
		this._play(DANCES[this.danceIndex], 0.35);
		this.state = 'dance';
		return DANCES[this.danceIndex];
	}

	changePose() {
		if (this.busy) return;
		this.gait = null;
		this._chain = 'idle';
		this._play('pose', 0.3);
		this.state = 'pose';
	}

	sit(anchor) {
		this.gait = null;
		this._chain = null;
		this.root.position.copy(anchor.position);
		this.root.rotation.y = anchor.facing;
		this._play('sitTalk', 0.45);
		this.state = 'sitting';
	}

	standUp() {
		if (this.state !== 'sitting') return;
		this._chain = null;
		this._play('idle', 0.4);
		this.state = 'idle';
	}

	/** Break out of a dance, pose or sit back to the neutral idle. */
	release() {
		if (!this.busy) return;
		this._chain = null;
		this._play('idle', 0.35);
		this.state = 'idle';
		this.gait = null;
	}

	_play(name, fade = 0.25) {
		const next = this.actions[name];
		if (!next || next === this.current) return;
		next.reset();
		next.enabled = true;
		next.setEffectiveWeight(1);
		next.fadeIn(fade).play();
		this.current?.fadeOut(fade);
		this.current = next;
	}

	_onFinished(e) {
		const finished = e.action.getClip().name;
		if (!ONE_SHOT.test(finished)) return;
		const next = this._chain ?? 'idle';
		this._chain = null;
		this._play(next, 0.18);
		if (next === 'idle') {
			this.state = 'idle';
			this.gait = null;
		} else {
			this.state = next.replace('Loop', '');
		}
	}

	/** Metres per second implied by the clip that is playing. */
	currentSpeed() {
		if (this.state === 'stopping') return this._stopSpeed ?? 0;
		return this.speeds[this.state] ?? 0;
	}

	update(dt) {
		this.mixer?.update(dt);

		// Alternate the two idles so a parked character doesn't loop one clip.
		if (this.state === 'idle') {
			this._idleTime = (this._idleTime ?? 0) + dt;
			const clip = this.current?.getClip().name;
			if (this._idleTime > 16 && (clip === 'idle' || clip === 'idleTalk')) {
				this._idleTime = 0;
				this._play(clip === 'idle' ? 'idleTalk' : 'idle', 1.2);
			}
		} else {
			this._idleTime = 0;
		}
	}
}
