import { Vector3 } from 'three';
import { WATER_LEVEL } from './terrain.js';

/**
 * Lets her wander on her own using the relaxed walk: pick a reachable spot,
 * stroll to it, pause, pick another. The same component is what a background
 * NPC would use, which is why the relaxed gait lives here rather than on the
 * player path.
 */
export class Wander {
	constructor(terrain, { radius = 45, isBlocked = () => false } = {}) {
		this.terrain = terrain;
		this.radius = radius;
		this.isBlocked = isBlocked;
		this.target = null;
		this.pause = 0;
		this.enabled = false;
		this._dir = new Vector3();
	}

	setEnabled(on, from) {
		this.enabled = on;
		this.target = null;
		this.pause = on ? 0.6 : 0;
		if (on && from) this.origin = from.clone();
	}

	/**
	 * Returns a unit direction to walk in, or null when she should stand still.
	 */
	update(dt, position) {
		if (!this.enabled) return null;

		if (this.pause > 0) {
			this.pause -= dt;
			return null;
		}
		if (!this.target || this.target.distanceTo(position) < 1.6) {
			this.target = this._pickTarget(position);
			this.pause = 2 + Math.random() * 4;
			return null;
		}

		this._dir.subVectors(this.target, position).setY(0);
		if (this._dir.lengthSq() < 1e-4) return null;
		this._dir.normalize();

		// give up on a spot she cannot reach rather than grinding into a tree
		const probe = position.clone().addScaledVector(this._dir, 1.2);
		if (this.isBlocked(probe.x, probe.z)) {
			this.target = null;
			this.pause = 0.4;
			return null;
		}
		return this._dir;
	}

	_pickTarget(position) {
		for (let i = 0; i < 40; i++) {
			const angle = Math.random() * Math.PI * 2;
			const distance = 8 + Math.random() * this.radius;
			const x = position.x + Math.cos(angle) * distance;
			const z = position.z + Math.sin(angle) * distance;
			const y = this.terrain.heightAt(x, z);
			if (y < WATER_LEVEL + 0.6) continue;
			if (this.terrain.slopeAt(x, z) > 0.3) continue;
			if (this.isBlocked(x, z)) continue;
			return new Vector3(x, y, z);
		}
		return null;
	}
}
