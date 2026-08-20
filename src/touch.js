/**
 * Touch controls in the Minecraft Bedrock arrangement: an analogue thumbstick at
 * bottom-left, a free look area over the rest of the screen, and a column of
 * action buttons at bottom-right. Two-finger pinch zooms the camera.
 *
 * The stick reports an analogue vector, and the look area feeds the same delta
 * fields the mouse writes to, so the rest of the game does not know or care which
 * input it is being driven by.
 */
const ACTIONS = [
	{ action: 'interact', label: 'E', hint: 'sit' },
	{ action: 'dance', label: 'F', hint: 'dance' },
	{ action: 'catwalkToggle', label: 'C', hint: 'catwalk' },
	{ action: 'autoStroll', label: 'T', hint: 'auto' },
	{ action: 'cameraToggle', label: 'V', hint: 'view' },
];

/**
 * True only for devices whose primary input is a finger.
 *
 * `navigator.maxTouchPoints > 0` is not enough on its own: plenty of Windows
 * laptops have a touchscreen and report ten touch points while the user is
 * driving a trackpad, and those should keep the keyboard and mouse controls.
 * Requiring the *primary* pointer to be coarse with no hover is what separates a
 * phone or tablet from a laptop that happens to have a touch panel. iPadOS 13+
 * reports itself as a Mac, so it needs the touch-point count as a tell.
 */
export function isTouchDevice() {
	const ua = navigator.userAgent;
	const iPhone = /iPhone|iPod/.test(ua);
	const iPad = /iPad/.test(ua)
		|| (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	const android = /Android/.test(ua) && /Mobile|Tablet/.test(ua);
	const touchFirst = matchMedia('(pointer: coarse) and (hover: none)').matches;
	return iPhone || iPad || android || touchFirst;
}

export class TouchControls {
	constructor(input) {
		this.input = input;
		this.stick = { x: 0, y: 0 };
		this.pointers = new Map();
		this.stickPointer = null;
		this.lookPointer = null;
		this.pinchDistance = 0;

		this.root = document.createElement('div');
		this.root.id = 'touch';
		this.root.innerHTML = `
			<div id="touch-look"></div>
			<div id="touch-stick"><div id="touch-knob"></div></div>
			<div id="touch-buttons">
				${ACTIONS.map(({ action, label, hint }) =>
					`<button data-action="${action}"><b>${label}</b><span>${hint}</span></button>`).join('')}
			</div>`;
		document.body.append(this.root);

		this.stickPad = this.root.querySelector('#touch-stick');
		this.knob = this.root.querySelector('#touch-knob');
		this.lookArea = this.root.querySelector('#touch-look');
		this.radius = 52;

		this._bindStick();
		this._bindLook();
		this._bindButtons();
	}

	_bindStick() {
		const centre = () => {
			const box = this.stickPad.getBoundingClientRect();
			return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
		};

		const move = (e) => {
			const origin = this.origin ?? centre();
			const dx = e.clientX - origin.x;
			const dy = e.clientY - origin.y;
			const length = Math.hypot(dx, dy) || 1;
			const clamped = Math.min(length, this.radius) / this.radius;
			this.stick.x = (dx / length) * clamped;
			this.stick.y = (dy / length) * clamped;
			this.knob.style.transform =
				`translate(${this.stick.x * this.radius}px, ${this.stick.y * this.radius}px)`;
		};

		this.stickPad.addEventListener('pointerdown', (e) => {
			this.stickPointer = e.pointerId;
			this.origin = centre();
			this.stickPad.setPointerCapture(e.pointerId);
			move(e);
			e.preventDefault();
		});
		this.stickPad.addEventListener('pointermove', (e) => {
			if (e.pointerId !== this.stickPointer) return;
			move(e);
			e.preventDefault();
		});
		const release = (e) => {
			if (e.pointerId !== this.stickPointer) return;
			this.stickPointer = null;
			this.stick.x = this.stick.y = 0;
			this.knob.style.transform = 'translate(0px, 0px)';
		};
		this.stickPad.addEventListener('pointerup', release);
		this.stickPad.addEventListener('pointercancel', release);
	}

	_bindLook() {
		this.lookArea.addEventListener('pointerdown', (e) => {
			this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			this.lookArea.setPointerCapture(e.pointerId);
			e.preventDefault();
		});

		this.lookArea.addEventListener('pointermove', (e) => {
			const previous = this.pointers.get(e.pointerId);
			if (!previous) return;
			const dx = e.clientX - previous.x;
			const dy = e.clientY - previous.y;
			previous.x = e.clientX;
			previous.y = e.clientY;

			if (this.pointers.size >= 2) {
				// two fingers: pinch to zoom instead of turning the camera
				const [a, b] = [...this.pointers.values()];
				const distance = Math.hypot(a.x - b.x, a.y - b.y);
				if (this.pinchDistance) this.input.mouse.wheel += (this.pinchDistance - distance) * 2.2;
				this.pinchDistance = distance;
				return;
			}
			this.pinchDistance = 0;
			// touch drags feel right a little slower than a mouse
			this.input.mouse.dx += dx * 0.65;
			this.input.mouse.dy += dy * 0.65;
			e.preventDefault();
		});

		const release = (e) => {
			this.pointers.delete(e.pointerId);
			if (this.pointers.size < 2) this.pinchDistance = 0;
		};
		this.lookArea.addEventListener('pointerup', release);
		this.lookArea.addEventListener('pointercancel', release);
	}

	_bindButtons() {
		for (const button of this.root.querySelectorAll('[data-action]')) {
			button.addEventListener('pointerdown', (e) => {
				e.preventDefault();
				button.classList.add('pressed');
				this.input.onAction(button.dataset.action);
			});
			const lift = () => button.classList.remove('pressed');
			button.addEventListener('pointerup', lift);
			button.addEventListener('pointercancel', lift);
			button.addEventListener('pointerleave', lift);
		}
	}
}
