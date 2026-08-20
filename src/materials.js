import {
	DoubleSide,
	MeshPhysicalMaterial,
	NoColorSpace,
	RepeatWrapping,
	SRGBColorSpace,
	TextureLoader,
} from 'three';

const TEX = '/assets/tex/';

/**
 * npc_1.fbx only embeds metallic maps, so every material arrives grey. The
 * colour and normal data lives beside it on disk (Female2_Tpose_Nude.fbm,
 * verified to be the same UV layout) and the roughness/AO set comes from
 * textures/npc_1. This table rewires them per material name.
 *
 * `cutout` materials are hair cards / eyelashes: alpha-tested rather than
 * blended so they depth-sort correctly.
 */
export const MATERIAL_TABLE = {
	Std_Skin_Head: { map: 'Std_Skin_Head_Diffuse.png', normalMap: 'Std_Skin_Head_Normal.png', roughnessMap: 'Std_Skin_Head_roughness.jpg', metalnessMap: 'Std_Skin_Head_metallic.jpg', aoMap: 'Std_Skin_Head_ao.jpg', skin: true },
	Std_Skin_Body: { map: 'Std_Skin_Body_Diffuse.jpg', normalMap: 'Std_Skin_Body_Normal.png', roughnessMap: 'Std_Skin_Body_roughness.jpg', metalnessMap: 'Std_Skin_Body_metallic.jpg', aoMap: 'Std_Skin_Body_ao.jpg', skin: true },
	Std_Skin_Arm: { map: 'Std_Skin_Arm_Diffuse.jpg', normalMap: 'Std_Skin_Arm_Normal.png', roughnessMap: 'Std_Skin_Arm_roughness.jpg', aoMap: 'Std_Skin_Arm_ao.jpg', skin: true },
	Std_Skin_Leg: { map: 'Std_Skin_Leg_Diffuse.jpg', normalMap: 'Std_Skin_Leg_Normal.png', roughnessMap: 'Std_Skin_Leg_roughness.jpg', metalnessMap: 'Std_Skin_Leg_metallic.jpg', aoMap: 'Std_Skin_Leg_ao.jpg', skin: true },
	Std_Nails: { map: 'Std_Nails_Diffuse.jpg', normalMap: 'Std_Nails_Normal.png', roughnessMap: 'Std_Nails_roughness.jpg', aoMap: 'Std_Nails_ao.jpg', roughness: 0.25, clearcoat: 0.6 },
	Std_Eyelash: { map: 'Std_Eyelash_Diffuse.jpg', normalMap: 'Std_Eyelash_Normal.png', alphaMap: 'Std_Eyelash_Opacity.jpg', roughnessMap: 'Std_Eyelash_roughness.jpg', cutout: 0.35, side: 'double' },
	Std_Eye_L: { map: 'Std_Eye_L_Diffuse.png', normalMap: 'Std_Eye_L_Normal.png', roughnessMap: 'Std_Eye_L_roughness.png', roughness: 0.15 },
	Std_Eye_R: { map: 'Std_Eye_R_Diffuse.png', normalMap: 'Std_Eye_R_Normal.png', roughnessMap: 'Std_Eye_R_roughness.png', roughness: 0.15 },
	Std_Cornea_L: { map: 'Std_Cornea_L_Diffuse.png', normalMap: 'Std_Cornea_L_Normal.png', alphaMap: 'Std_Cornea_L_Opacity.png', cornea: true },
	Std_Cornea_R: { map: 'Std_Cornea_R_Diffuse.png', normalMap: 'Std_Cornea_R_Normal.png', alphaMap: 'Std_Cornea_R_Opacity.png', cornea: true },
	Std_Tongue: { map: 'Std_Tongue_Diffuse.jpg', normalMap: 'Std_Tongue_Normal.jpg', roughness: 0.35 },
	Teeth: { map: 'Teeth_Diffuse.jpg', roughnessMap: 'Teeth_roughness.png', roughness: 0.3 },
	Mouth: { map: 'Mouth_Diffuse.jpg', roughnessMap: 'Mouth_roughness.png', roughness: 0.5 },
	Female_Angled_Transparency: { map: 'Female_Angled_Transparency_Diffuse.png', alphaMap: 'Female_Angled_Transparency_Opacity.jpg', roughnessMap: 'Female_Angled_Transparency_roughness.png', cutout: 0.5, side: 'double' },
	Female_Angled_Base_Transparency: { map: 'Female_Angled_Base_Transparency_Diffuse.png', alphaMap: 'Female_Angled_Base_Transparency_Opacity.png', roughnessMap: 'Female_Angled_Base_Transparency_roughness.png', cutout: 0.5, side: 'double' },
	// The hair mesh's three slots share one texture set on disk; Front_* and
	// scalp_* have no colour map of their own, so they reuse the hair maps.
	hair_Transparency: { map: 'hair_Transparency_Diffuse.png', alphaMap: 'hair_Transparency_Opacity.jpg', cutout: 0.5, side: 'double', hair: true },
	Front_Transparency: { map: 'Front_Transparency_Diffuse.png', alphaMap: 'hair_Transparency_Opacity.jpg', aoMap: 'Front_Transparency_ao.jpg', cutout: 0.5, side: 'double', hair: true },
	scalp_Transparency: { map: 'hair_Transparency_Diffuse.png', alphaMap: 'scalp_Transparency_Opacity.jpg', cutout: 0.5, side: 'double', hair: true },
};

const COLOR_SLOTS = new Set(['map']);
const cache = new Map();

export function createTextureSet(loader = new TextureLoader(), onProgress) {
	const pending = new Set();
	const get = (file, slot) => {
		const key = `${file}|${slot}`;
		if (cache.has(key)) return cache.get(key);
		const url = TEX + file;
		pending.add(url);
		const tex = loader.load(url, () => { pending.delete(url); onProgress?.(url); },
			undefined, () => { pending.delete(url); console.warn('texture failed:', url); });
		tex.wrapS = tex.wrapT = RepeatWrapping; // body UVs tile across 6 UDIM columns
		tex.colorSpace = COLOR_SLOTS.has(slot) ? SRGBColorSpace : NoColorSpace;
		tex.anisotropy = 8;
		cache.set(key, tex);
		return tex;
	};
	return { get, pending };
}

const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap'];

/** Build the replacement material for one FBX material slot. */
export function buildMaterial(name, textures, original) {
	const spec = MATERIAL_TABLE[name];
	const mat = new MeshPhysicalMaterial({ name });

	if (!spec) {
		mat.color.copy(original?.color ?? mat.color);
		mat.roughness = 0.7;
		return mat;
	}

	for (const slot of SLOTS) {
		if (spec[slot]) mat[slot] = textures.get(spec[slot], slot);
	}

	mat.roughness = spec.roughness ?? (spec.roughnessMap ? 1 : 0.65);
	mat.metalness = spec.metalnessMap ? 1 : 0;
	// the sky environment map is bright; skin and hair blow out at full strength
	mat.envMapIntensity = 0.45;
	if (spec.aoMap) mat.aoMapIntensity = 0.6;
	if (spec.normalMap) mat.normalScale.setScalar(1);
	if (spec.side === 'double') mat.side = DoubleSide;

	if (spec.cutout !== undefined) {
		mat.transparent = false;
		mat.alphaTest = spec.cutout;
		mat.depthWrite = true;
	}
	if (spec.cornea) {
		mat.transparent = true;
		mat.depthWrite = false;
		mat.opacity = 0.35;
		mat.roughness = 0.05;
		mat.metalness = 0;
		mat.clearcoat = 1;
	}
	if (spec.clearcoat) mat.clearcoat = spec.clearcoat;
	if (spec.skin) {
		// A touch of sheen stands in for subsurface scattering. Kept low, because
		// under a bright sky it reads as chalk rather than skin.
		mat.sheen = 0.08;
		mat.sheenRoughness = 0.9;
		mat.sheenColor.setHex(0xffcdbb);
	}
	if (spec.hair) {
		mat.roughness = 0.42;
		mat.envMapIntensity = 0.3;
		mat.color.setHex(0xd6c6b0); // the source map is near-white platinum
	}
	return mat;
}
