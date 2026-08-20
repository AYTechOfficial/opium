/**
 * Quality tiers picked at boot. Everything expensive reads from here so a
 * weaker machine can still run the same world.
 */
export const QUALITY = {
	medium: {
		label: 'Medium',
		blurb: 'Runs on integrated graphics. Simple water, lighter grass.',
		pixelRatio: 1,
		shadowMap: 1024,
		shadowDistance: 22,
		terrainSegments: 192,
		grass: { radius: 22, cell: 0.55, shadows: false },
		treeCount: 320,
		reeds: 900,
		waterMode: 'simple',
		waterReflection: 0,
		anisotropy: 4,
		fog: [70, 230],
	},
	high: {
		label: 'High',
		blurb: 'Reflective water, dense wind-blown grass. A good default.',
		pixelRatio: 1.35,
		shadowMap: 2048,
		shadowDistance: 32,
		terrainSegments: 320,
		grass: { radius: 34, cell: 0.42, shadows: false },
		treeCount: 520,
		reeds: 1600,
		waterMode: 'reflective',
		waterReflection: 512,
		anisotropy: 8,
		fog: [90, 320],
	},
	realistic: {
		label: 'Realistic',
		blurb: 'Full reflections, grass shadows, maximum draw distance.',
		pixelRatio: 1.75,
		shadowMap: 3072,
		shadowDistance: 38,
		terrainSegments: 448,
		grass: { radius: 42, cell: 0.36, shadows: true },
		treeCount: 760,
		reeds: 2600,
		waterMode: 'reflective',
		waterReflection: 1024,
		anisotropy: 16,
		fog: [120, 460],
	},
};

export function resolveQuality(name, { touch = false } = {}) {
	const base = QUALITY[name] ? { name, ...QUALITY[name] } : { name: 'high', ...QUALITY.high };
	if (!touch) return base;

	// Phones and tablets have the pixels but not the fill rate: a retina iPad at
	// pixelRatio 2 is drawing four times the work of a laptop for the same frame.
	return {
		...base,
		pixelRatio: Math.min(base.pixelRatio, 1.25),
		shadowMap: Math.min(base.shadowMap, 1024),
		shadowDistance: Math.min(base.shadowDistance, 26),
		terrainSegments: Math.min(base.terrainSegments, 256),
		treeCount: Math.round(base.treeCount * 0.7),
		reeds: Math.round(base.reeds * 0.6),
		waterMode: base.name === 'realistic' ? base.waterMode : 'simple',
		waterReflection: Math.min(base.waterReflection, 512),
		anisotropy: Math.min(base.anisotropy, 4),
		grass: {
			...base.grass,
			radius: base.grass.radius * 0.7,
			cell: base.grass.cell * 1.15,
			shadows: false,
		},
	};
}
