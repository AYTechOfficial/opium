import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { POND, WATER_LEVEL } from './terrain.js';

const easeInOut = (t) => t * t * (3 - 2 * t);

/**
 * A short camera move across the pond before she sits down: it lifts off from
 * wherever the third-person camera was, skims the water, then settles into the
 * pose the third-person rig will resume from, so the hand-back is not a cut.
 */
export class PondCinematic {
	constructor(camera) {
		this.camera = camera;
		this.active = false;
		this.elapsed = 0;
		this.duration = 3.2;
		this._look = new Vector3();
		this._pos = new Vector3();
	}

	start(startPosition, endPosition, endTarget, duration = 3.2) {
		const centre = new Vector3(POND.x, WATER_LEVEL + 0.6, POND.z);
		const toCentre = new Vector3().subVectors(centre, startPosition).setY(0).normalize();
		const side = new Vector3(-toCentre.z, 0, toCentre.x);

		this.curve = new CatmullRomCurve3([
			startPosition.clone(),
			startPosition.clone().lerp(centre, 0.35).setY(WATER_LEVEL + 5.5).addScaledVector(side, 6),
			centre.clone().addScaledVector(side, -POND.radius * 0.5).setY(WATER_LEVEL + 1.5),
			centre.clone().addScaledVector(toCentre, POND.radius * 0.45).setY(WATER_LEVEL + 3.2),
			endPosition.clone(),
		], false, 'catmullrom', 0.35);

		this.centre = centre;
		this.endTarget = endTarget.clone();
		this.duration = duration;
		this.elapsed = 0;
		this.active = true;
	}

	/** Returns true while the cinematic owns the camera. */
	update(dt) {
		if (!this.active) return false;
		this.elapsed += dt;
		const t = Math.min(1, this.elapsed / this.duration);

		this.curve.getPointAt(easeInOut(t), this._pos);
		this.camera.position.copy(this._pos);

		// hold on the water, then hand the gaze over to the character
		const handover = MathUtils.smoothstep(t, 0.68, 1);
		this._look.copy(this.centre).lerp(this.endTarget, handover);
		this.camera.lookAt(this._look);

		if (t >= 1) this.active = false;
		return true;
	}
}
