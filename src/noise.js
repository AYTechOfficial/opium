/** Deterministic value noise + fbm. Seeded so the world is reproducible. */
export function makeNoise(seed = 1337) {
	const hash = (x, y) => {
		let h = x * 374761393 + y * 668265263 + seed * 2246822519;
		h = (h ^ (h >>> 13)) * 1274126177;
		return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
	};
	const smooth = (t) => t * t * (3 - 2 * t);

	const value = (x, y) => {
		const xi = Math.floor(x);
		const yi = Math.floor(y);
		const xf = smooth(x - xi);
		const yf = smooth(y - yi);
		const a = hash(xi, yi);
		const b = hash(xi + 1, yi);
		const c = hash(xi, yi + 1);
		const d = hash(xi + 1, yi + 1);
		return (a + (b - a) * xf) * (1 - yf) + (c + (d - c) * xf) * yf;
	};

	const fbm = (x, y, octaves = 5, lacunarity = 2.0, gain = 0.5) => {
		let sum = 0;
		let amp = 1;
		let norm = 0;
		let fx = x;
		let fy = y;
		for (let i = 0; i < octaves; i++) {
			sum += value(fx, fy) * amp;
			norm += amp;
			amp *= gain;
			fx *= lacunarity;
			fy *= lacunarity;
		}
		return sum / norm;
	};

	return { value, fbm, hash };
}
