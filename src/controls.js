import { MathUtils, Vector3 } from 'three';

const KEY_MAP = {
	KeyW: 'forward', ArrowUp: 'forward',
	KeyS: 'back', ArrowDown: 'back',
	KeyA: 'left', ArrowLeft: 'left',
	KeyD: 'right', ArrowRight: 'right',
	ShiftLeft: 'catwalk', ShiftRight: 'catwalk',
};

const ACTION_KEYS = {
	KeyC: 'catwalkToggle',
	KeyE: 'interact',
	KeyF: 'dance',
	KeyG: 'pose',
	KeyT: 'autoStroll',
	KeyV: 'cameraToggle',
	KeyH: 'help',
};

export class Input {
	constructor(domElement, { pointerLock = true } = {}) {
		this.keys = new Set();
		this.mouse = { dx: 0, dy: 0, wheel: 0 };
		this.locked = false;
		this.onAction = () => {};
		this.dom = domElement;
		this.touch = null;   // set by main when a TouchControls is attached

		addEventListener('keydown', (e) => {
			if (e.repeat) return;
			const action = KEY_MAP[e.code];
			if (action) { this.keys.add(action); e.preventDefault(); }
			const oneShot = ACTION_KEYS[e.code];
			if (oneShot) { this.onAction(oneShot); e.preventDefault(); }
		});
		addEventListener('keyup', (e) => {
			const action = KEY_MAP[e.code];
			if (action) this.keys.delete(action);
		});
		addEventListener('blur', () => this.keys.clear());

		if (pointerLock) {
			domElement.addEventListener('click', () => {
				if (!this.locked) domElement.requestPointerLock?.();
			});
		}
		document.addEventListener('pointerlockchange', () => {
			this.locked = document.pointerLockElement === domElement;
		});
		addEventListener('mousemove', (e) => {
			if (!this.locked) return;
			this.mouse.dx += e.movementX;
			this.mouse.dy += e.movementY;
		});
		domElement.addEventListener('wheel', (e) => {
			this.mouse.wheel += e.deltaY;
			e.preventDefault();
		}, { passive: false });
	}

	has(action) { return this.keys.has(action); }

	/**
	 * Movement on the ground plane, in camera space: -z is forward. Keys win when
	 * they are held, otherwise the touch stick drives it, analogue.
	 */
	movement(out = { x: 0, z: 0 }) {
		const x = (this.has('right') ? 1 : 0) - (this.has('left') ? 1 : 0);
		const z = (this.has('back') ? 1 : 0) - (this.has('forward') ? 1 : 0);
		if (x || z) {
			out.x = x;
			out.z = z;
			return out;
		}
		const stick = this.touch?.stick;
		if (stick && (stick.x || stick.y)) {
			out.x = stick.x;
			out.z = stick.y;   // stick y is already screen-down = backwards
			return out;
		}
		out.x = out.z = 0;
		return out;
	}

	consumeMouse() {
		const out = { ...this.mouse };
		this.mouse.dx = this.mouse.dy = this.mouse.wheel = 0;
		return out;
	}
}

/** Orbiting third-person camera that trails the character and avoids terrain. */
export class ThirdPersonCamera {
	constructor(camera) {
		this.camera = camera;
		this.yaw = Math.PI;
		this.pitch = 0.2;
		this.distance = 4.2;
		this.target = new Vector3();
		this._pos = new Vector3();
		this._look = new Vector3();
	}

	handleMouse(m) {
		this.yaw -= m.dx * 0.0025;
		this.pitch = MathUtils.clamp(this.pitch + m.dy * 0.002, -0.3, 1.15);
		this.distance = MathUtils.clamp(this.distance + m.wheel * 0.004, 1.2, 18);
	}

	/** Where the camera wants to be, without moving it. Used by the cinematic. */
	desiredPosition(focus, heightAt, out = new Vector3()) {
		const cp = Math.cos(this.pitch);
		out.set(
			focus.x + Math.sin(this.yaw) * cp * this.distance,
			focus.y + Math.sin(this.pitch) * this.distance + 0.35,
			focus.z + Math.cos(this.yaw) * cp * this.distance,
		);
		const floor = heightAt(out.x, out.z) + 0.45;
		if (out.y < floor) out.y = floor;
		return out;
	}

	update(dt, focus, heightAt, snap = false) {
		this.target[snap ? 'copy' : 'lerp'](focus, snap ? 1 : 1 - Math.exp(-12 * dt));
		this.desiredPosition(this.target, heightAt, this._pos);
		this.camera.position.copy(this._pos);
		this.camera.lookAt(this._look.copy(this.target));
	}
}
