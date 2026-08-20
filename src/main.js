import {
	ACESFilmicToneMapping,
	Clock,
	MathUtils,
	PCFSoftShadowMap,
	PerspectiveCamera,
	Scene,
	SRGBColorSpace,
	TextureLoader,
	RepeatWrapping,
	Vector3,
	WebGLRenderer,
} from 'three';
import { Character, DANCES } from './character.js';
import { PondCinematic } from './cinematic.js';
import { Input, ThirdPersonCamera } from './controls.js';
import { TouchControls, isTouchDevice } from './touch.js';
import { buildBench } from './props.js';
import { resolveQuality } from './quality.js';
import { buildSky } from './sky.js';
import { POND, WATER_LEVEL, WORLD_SIZE, buildTerrainMesh, makeTerrain } from './terrain.js';
import { GrassField, buildForest, buildReeds, wind } from './vegetation.js';
import { buildWater } from './water.js';
import { Wander } from './wander.js';

const canvas = document.getElementById('scene');
const hud = {
	overlay: document.getElementById('overlay'),
	bar: document.getElementById('bar'),
	status: document.getElementById('status'),
	stats: document.getElementById('stats'),
	report: document.getElementById('report'),
	log: document.getElementById('log'),
	help: document.getElementById('help'),
	prompt: document.getElementById('prompt'),
	quality: document.getElementById('quality'),
};

const params = new URLSearchParams(location.search);
const onTouch = params.has('touch') ? params.get('touch') !== '0' : isTouchDevice();
if (onTouch) document.body.classList.add('touch');
const quality = resolveQuality(await pickQuality(), { touch: onTouch });
document.getElementById('boot')?.classList.add('gone');
hud.overlay.classList.remove('gone');

/** Boot menu: resolves once the player picks a tier (or ?q= preselects one). */
function pickQuality() {
	const preset = params.get('q');
	if (preset) return Promise.resolve(preset);
	return new Promise((resolve) => {
		hud.quality.addEventListener('click', (e) => {
			const tier = e.target.closest('[data-tier]')?.dataset.tier;
			if (tier) resolve(tier);
		});
	});
}

const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.78;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;

const scene = new Scene();
const camera = new PerspectiveCamera(56, innerWidth / innerHeight, 0.1, 24000);

hud.status.textContent = 'building the valley…';
const terrain = makeTerrain();
const { sun } = buildSky(scene, renderer, quality);

const loader = new TextureLoader();
const load = (file, { srgb = false, repeat = 1 } = {}) => {
	const tex = loader.load(`/assets/gen/${file}`);
	tex.wrapS = tex.wrapT = RepeatWrapping;
	tex.anisotropy = quality.anisotropy;
	if (srgb) tex.colorSpace = SRGBColorSpace;
	if (repeat !== 1) tex.repeat.setScalar(repeat);
	return tex;
};
const worldTextures = {
	ground: load('ground_color.jpg', { srgb: true }),
	groundNormal: load('ground_normal.jpg'),
	rock: load('rock_color.jpg', { srgb: true }),
	rockNormal: load('rock_normal.jpg'),
	bark: load('bark_color.jpg', { srgb: true, repeat: 3 }),
	barkNormal: load('bark_normal.jpg', { repeat: 3 }),
	barkRoughness: load('bark_roughness.jpg', { repeat: 3 }),
	leaves: load('leaves.png', { srgb: true }),
	waterNormal: load('water_normal.jpg'),
};

scene.add(buildTerrainMesh(terrain, worldTextures, quality));
const water = buildWater(worldTextures.waterNormal, sun.position.clone().normalize(), quality);
scene.add(water);

// Where she starts: dry, flat, and away from the water. Chosen before the trees
// so the forest can leave a clearing there.
const spawn = findSpawn();
const forest = buildForest(terrain, worldTextures, quality, {
	clearings: [
		{ x: spawn.x, z: spawn.z, r: 24 },
		{ x: POND.x, z: POND.z, r: POND.radius + 6 },
	],
});
scene.add(forest);
scene.add(buildReeds(terrain, quality));
const grass = new GrassField(terrain, quality);
scene.add(grass.mesh);
const obstacles = forest.userData.obstacles;

const character = new Character();
scene.add(character.root);

// ?touch=1 forces the on-screen controls on for testing, ?touch=0 forces them off
const input = new Input(canvas, { pointerLock: !onTouch });
if (onTouch) input.touch = new TouchControls(input);
const camRig = new ThirdPersonCamera(camera);
const cinematic = new PondCinematic(camera);

const report = await character.load((label, ratio) => {
	if (typeof ratio === 'number') {
		hud.bar.style.width = `${Math.round(ratio * 100)}%`;
		hud.status.textContent = `loading ${label}…`;
	}
});

// The bench is sized from the sit-talk animation's hip height so she lands on it.
const bench = buildBench(terrain, { seatHeight: report.seatHipHeight - 0.06 });
scene.add(bench);

character.root.position.copy(spawn);
camRig.target.copy(spawn);
const wander = new Wander(terrain, { isBlocked: blocked });

hud.report.innerHTML = [
	`<b>${quality.label}</b> · ${report.collapse.boneCount} bones, ${report.collapse.collapsed} duplicate FBX hierarchies collapsed`,
	`${report.clips.length} clips · ${report.materials.applied.length}/${report.materials.applied.length + report.materials.missing.length} materials textured`,
	`walk ${report.speeds.walk.toFixed(2)} m/s — clip is ${report.native.walk.toFixed(2)} m/s at ${character.steps.walk} steps, ×${report.timeScales.walk.toFixed(2)}`,
	`stroll ${report.speeds.stroll.toFixed(2)} m/s (×${report.timeScales.stroll.toFixed(2)}) · catwalk ${report.speeds.catwalk.toFixed(2)} m/s (×${report.timeScales.catwalk.toFixed(2)})`,
	`step lengths: ${Object.entries(character.stepLength).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}cm/${character.steps[k]}`).join(' · ')}`,
	`height ${report.height.toFixed(2)} m · bench seat ${(report.seatHipHeight - 0.06).toFixed(2)} m`,
].join('<br>');

hud.overlay.classList.add('hidden');
hud.status.textContent = '';

// Handle for debugging from the console or an automated check.
window.__game = { character, terrain, quality, report };

/** An open, level, dry spot to start from — trees are kept away from it later. */
function findSpawn() {
	for (let r = 10; r < 120; r += 3) {
		for (let a = 0; a < 24; a++) {
			const angle = (a / 24) * Math.PI * 2;
			const x = Math.cos(angle) * r;
			const z = Math.sin(angle) * r;
			const y = terrain.heightAt(x, z);
			if (y > WATER_LEVEL + 1.5 && y < 26 && terrain.slopeAt(x, z) < 0.14) {
				return new Vector3(x, y, z);
			}
		}
	}
	return new Vector3(0, terrain.heightAt(0, 0), 0);
}

function blocked(x, z) {
	if (Math.abs(x) > WORLD_SIZE / 2 - 8 || Math.abs(z) > WORLD_SIZE / 2 - 8) return true;
	if (terrain.heightAt(x, z) < WATER_LEVEL + 0.12) return true;
	if (terrain.slopeAt(x, z) > 0.62) return true;
	for (const o of obstacles) {
		const dx = x - o.x;
		const dz = z - o.z;
		if (dx * dx + dz * dz < (o.r + 0.35) ** 2) return true;
	}
	return false;
}

let catwalkMode = false;
let autoStroll = false;
let idleSince = 0;
let snapCamera = false;
const AUTO_STROLL_DELAY = 12;

const sitAnchor = bench.userData.sitAnchor;
const nearBench = () => character.root.position.distanceTo(sitAnchor.position) < 2.4;

input.onAction = (action) => {
	switch (action) {
		case 'catwalkToggle':
			catwalkMode = !catwalkMode;
			flash(`catwalk ${catwalkMode ? 'on' : 'off'}`);
			break;
		case 'autoStroll':
			setAutoStroll(!autoStroll, true);
			break;
		case 'dance':
			flash(`dance: ${character.dance().replace('dance', '').toLowerCase()}`);
			break;
		case 'pose':
			character.changePose();
			break;
		case 'cameraToggle':
			camRig.distance = camRig.distance > 3 ? 1.7 : 4.2;
			break;
		case 'help':
			hud.help.classList.toggle('hidden');
			break;
		case 'interact':
			if (character.state === 'sitting') {
				character.standUp();
				flash('stood up');
			} else if (nearBench()) {
				sitWithCinematic();
			} else if (character.busy) {
				character.release();
			}
			break;
	}
};

function setAutoStroll(on, announce = false) {
	autoStroll = on;
	wander.setEnabled(on, character.root.position);
	if (announce) flash(`she walks on her own: ${on ? 'on' : 'off'}`);
}

let flashTimer = 0;
function flash(text) {
	hud.prompt.textContent = text;
	hud.prompt.classList.remove('hidden');
	flashTimer = 2.2;
}

/** E near the bench: sweep the camera over the pond, then settle behind her. */
function sitWithCinematic() {
	character.sit(sitAnchor);
	setAutoStroll(false);

	const focus = sitAnchor.position.clone();
	focus.y += character.height * 0.55;
	camRig.yaw = sitAnchor.facing;
	camRig.pitch = 0.16;
	camRig.distance = 3.1;
	const endPosition = camRig.desiredPosition(focus, terrain.heightAt);
	cinematic.start(camera.position.clone(), endPosition, focus, 3.2);
}

const clock = new Clock();
const desired = new Vector3();
const moveAxis = { x: 0, z: 0 };
const focus = new Vector3();
const yAxis = new Vector3(0, 1, 0);
let facing = character.root.rotation.y;
let smoothedY = character.root.position.y;
let fps = 60;
const clipLog = [];

function step(dt) {
	camRig.handleMouse(input.consumeMouse());
	wind.time.value += dt;
	wind.strength.value = 0.75 + 0.35 * Math.sin(wind.time.value * 0.21);
	water.userData.tick?.(dt);

	const move = input.movement(moveAxis);
	const playerInput = move.x !== 0 || move.z !== 0;

	if (playerInput) {
		idleSince = 0;
		if (autoStroll) setAutoStroll(false);
		if (character.state === 'sitting') character.standUp();
		else if (character.busy) character.release();
	} else {
		idleSince += dt;
		// left alone for a while, she wanders off using the relaxed walk
		if (!autoStroll && !character.busy && idleSince > AUTO_STROLL_DELAY) setAutoStroll(true);
	}

	let direction = null;
	let gait = null;
	if (playerInput) {
		direction = desired.set(move.x, 0, move.z).normalize().applyAxisAngle(yAxis, camRig.yaw);
		gait = (catwalkMode || input.has('catwalk')) ? 'catwalk' : 'walk';
	} else {
		const wandered = wander.update(dt, character.root.position);
		if (wandered) {
			direction = desired.copy(wandered);
			gait = 'stroll';
		}
	}

	if (direction && !character.busy) {
		facing = smoothAngle(facing, Math.atan2(direction.x, direction.z) + Math.PI, dt, gait === 'stroll' ? 4.5 : 9);
		character.setGait(gait);
	} else if (!character.busy) {
		character.setGait(null);
	}
	if (character.state !== 'sitting') character.root.rotation.y = facing;

	const speed = character.currentSpeed();
	if (speed > 0.001 && character.state !== 'sitting') {
		const fx = -Math.sin(facing);
		const fz = -Math.cos(facing);
		const nx = character.root.position.x + fx * speed * dt;
		const nz = character.root.position.z + fz * speed * dt;
		if (!blocked(nx, nz)) {
			character.root.position.set(nx, character.root.position.y, nz);
		} else if (!blocked(nx, character.root.position.z)) {
			character.root.position.x = nx;
		} else if (!blocked(character.root.position.x, nz)) {
			character.root.position.z = nz;
		}
	}

	if (character.state === 'sitting') {
		character.root.position.copy(sitAnchor.position);
		character.root.rotation.y = sitAnchor.facing;
		facing = sitAnchor.facing;
		smoothedY = sitAnchor.position.y;
	} else {
		const ground = terrain.heightAt(character.root.position.x, character.root.position.z);
		smoothedY = MathUtils.lerp(smoothedY, ground, 1 - Math.exp(-16 * dt));
		character.root.position.y = smoothedY;
	}

	character.update(dt);
	grass.update(character.root.position);

	focus.copy(character.root.position);
	focus.y += character.height * (character.state === 'sitting' ? 0.55 : 0.8);

	if (!cinematic.update(dt)) {
		camRig.update(dt, focus, terrain.heightAt, snapCamera);
		snapCamera = false;
	} else {
		snapCamera = true;
	}

	// keep the shadow frustum tight around wherever she is
	sun.target.position.copy(character.root.position);
	sun.position.copy(character.root.position).add(sunOffset);

	if (flashTimer > 0) {
		flashTimer -= dt;
		if (flashTimer <= 0) hud.prompt.classList.add('hidden');
	} else if (nearBench() && character.state !== 'sitting') {
		hud.prompt.textContent = 'E — sit on the bench';
		hud.prompt.classList.remove('hidden');
	} else if (!hud.prompt.classList.contains('hidden')) {
		hud.prompt.classList.add('hidden');
	}
}

const sunOffset = sun.position.clone();

function smoothAngle(current, target, dt, rate) {
	const delta = ((target - current + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
	return current + delta * (1 - Math.exp(-rate * dt));
}

renderer.setAnimationLoop(() => {
	const dt = Math.min(clock.getDelta(), 0.05);
	step(dt);
	renderer.render(scene, camera);

	const clip = character.current?.getClip().name;
	if (clip && clipLog[clipLog.length - 1]?.clip !== clip) {
		clipLog.push({ clip, t: performance.now() / 1000 });
		if (clipLog.length > 7) clipLog.shift();
		hud.log.innerHTML = clipLog.map((e) => `${e.t.toFixed(1)}s  ${e.clip}`).join('<br>');
	}

	fps = MathUtils.lerp(fps, 1 / Math.max(dt, 1e-4), 0.05);
	hud.stats.textContent = [
		`${fps.toFixed(0)} fps`,
		`${character.state}${character.gait ? ` (${character.gait})` : ''}`,
		`clip: ${clip ?? '-'}`,
		`${character.currentSpeed().toFixed(2)} m/s`,
		`x ${character.root.position.x.toFixed(0)} z ${character.root.position.z.toFixed(0)}`,
		catwalkMode ? 'catwalk' : '',
		autoStroll ? `auto-stroll -> ${wander.target ? `${wander.target.x.toFixed(0)},${wander.target.z.toFixed(0)}` : 'searching'}` : '',
		onTouch ? 'touch' : (input.locked ? 'mouse locked' : 'click to look'),
	].filter(Boolean).join('   ');
});

addEventListener('resize', () => {
	camera.aspect = innerWidth / innerHeight;
	camera.updateProjectionMatrix();
	renderer.setSize(innerWidth, innerHeight);
});

// Debug hooks: ?q=high&demo=walk|stroll|catwalk|dance|sit&dist=&yaw=&pitch=
const demo = params.get('demo');
if (params.has('dist')) camRig.distance = Number(params.get('dist'));
if (params.has('yaw')) camRig.yaw = Number(params.get('yaw'));
if (params.has('pitch')) camRig.pitch = Number(params.get('pitch'));
if (demo === 'dance') character.dance();
if (demo === 'stroll') setAutoStroll(true);
if (demo === 'walk' || demo === 'catwalk') {
	catwalkMode = demo === 'catwalk';
	input.keys.add('forward');
}
if (onTouch) hud.help.classList.add('gone');
if (params.has('autostop')) {
	setTimeout(() => input.keys.delete('forward'), Number(params.get('autostop')) * 1000);
}
