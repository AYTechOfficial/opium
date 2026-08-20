import { Skeleton } from 'three';

/**
 * FBXLoader cannot share one FBX skeleton across several geometries
 * ("skeleton attached to more than one geometry is not supported"). For this
 * character it emits six nested copies of the 101-bone hierarchy, so a clip
 * bound by bone name only drives whichever copy is found first and the nesting
 * compounds transforms.
 *
 * Collapse them: keep the first copy, rebind every SkinnedMesh onto it, and
 * detach the rest. Bone order and boneInverses are preserved per mesh, so skin
 * weights stay valid.
 */
export function collapseDuplicateSkeletons(root) {
	const meshes = [];
	root.traverse((o) => {
		if (o.isSkinnedMesh) meshes.push(o);
	});
	if (meshes.length === 0) return { collapsed: 0, boneCount: 0 };

	const seen = new Map();
	const duplicateRoots = [];
	collect(root, seen, duplicateRoots);
	if (duplicateRoots.length === 0) {
		return { collapsed: 0, boneCount: seen.size };
	}

	for (const mesh of meshes) {
		const bones = mesh.skeleton.bones.map((b) => seen.get(b.name) || b);
		mesh.bind(new Skeleton(bones, mesh.skeleton.boneInverses), mesh.bindMatrix);
	}
	for (const dup of duplicateRoots) dup.parent?.remove(dup);

	return { collapsed: duplicateRoots.length, boneCount: seen.size };
}

function collect(node, seen, duplicateRoots) {
	for (const child of [...node.children]) {
		if (child.isBone) {
			if (seen.has(child.name)) {
				duplicateRoots.push(child);
				continue; // don't descend into a duplicate subtree
			}
			seen.set(child.name, child);
		}
		collect(child, seen, duplicateRoots);
	}
}
