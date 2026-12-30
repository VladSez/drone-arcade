/** Shapes for a bake scene. Import these from the scene module, not from bake.ts. */
import type { Chart, Surface, Vec } from './bake.ts'

/** Corners of a rectangle, lit on the side u × v points to. */
export function quad(origin: Vec, u: Vec, v: Vec) {
	const at = (s: number, t: number) => origin.map((value, i) => value + u[i] * s + v[i] * t)
	return [at(0, 0), at(1, 0), at(1, 1), at(0, 0), at(1, 1), at(0, 1)].flat()
}

/** The six faces of a box as origin, u and v: +x, −x, +y, −y, +z, −z. With `inward`, they face into it, as for a room. */
export function boxFaces([x0, y0, z0]: Vec, [x1, y1, z1]: Vec, inward = false) {
	const w = x1 - x0
	const h = y1 - y0
	const d = z1 - z0
	const faces: Record<string, [Vec, Vec, Vec]> = {
		right: [[x1, y0, z1], [0, 0, -d], [0, h, 0]],
		left: [[x0, y0, z0], [0, 0, d], [0, h, 0]],
		top: [[x0, y1, z1], [w, 0, 0], [0, 0, -d]],
		bottom: [[x0, y0, z0], [w, 0, 0], [0, 0, d]],
		front: [[x0, y0, z1], [w, 0, 0], [0, h, 0]],
		back: [[x1, y0, z0], [-w, 0, 0], [0, h, 0]],
	}
	if (inward)
		for (const name in faces) {
			// Start at the other end of u, so the face turns over but keeps its place.
			const [o, u, v] = faces[name]
			faces[name] = [o.map((value, i) => value + u[i]) as Vec, u.map((value) => -value) as Vec, v]
		}
	return faces
}

/** Triangles of a whole box. */
export function box(min: Vec, max: Vec, inward = false) {
	return Object.values(boxFaces(min, max, inward)).flatMap((face) => quad(...face))
}

/** One lightmap per face of a box, at a given number of texels per metre. */
export function boxCharts(name: string, min: Vec, max: Vec, density: number, { inward = false, skip = [] as string[] } = {}): Chart[] {
	return Object.entries(boxFaces(min, max, inward))
		.filter(([face]) => !skip.includes(face))
		.map(([face, [origin, u, v]]) => ({
			name: name + '-' + face,
			origin,
			u,
			v,
			width: Math.max(2, Math.round(Math.hypot(...u) * density)),
			height: Math.max(2, Math.round(Math.hypot(...v) * density)),
		}))
}

type Node3D = {
	isMesh?: boolean
	visible?: boolean
	matrixWorld: { elements: ArrayLike<number> }
	geometry?: { attributes: { position: { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number } }; index?: { array: ArrayLike<number> } | null }
	material?: { color?: { r: number; g: number; b: number } }
	updateMatrixWorld(force?: boolean): void
	traverseVisible(visit: (node: Node3D) => void): void
}
/** Surfaces of a Three.js object, in world space. Pass average colours, because textures are not read. */
export function surfacesOf(root: Node3D, albedoOf: (mesh: Node3D) => Vec | null = ({ material }) => {
	const color = material?.color
	return color ? [color.r, color.g, color.b] : [0.5, 0.5, 0.5]
}): Surface[] {
	root.updateMatrixWorld(true)
	const surfaces: Surface[] = []
	root.traverseVisible((node) => {
		if (!node.isMesh || !node.geometry) return
		const albedo = albedoOf(node)
		if (!albedo) return
		const { position } = node.geometry.attributes
		const m = node.matrixWorld.elements
		const positions = new Float64Array(position.count * 3)
		for (let i = 0; i < position.count; i++) {
			const x = position.getX(i)
			const y = position.getY(i)
			const z = position.getZ(i)
			for (let axis = 0; axis < 3; axis++) positions[i * 3 + axis] = m[axis] * x + m[axis + 4] * y + m[axis + 8] * z + m[axis + 12]
		}
		surfaces.push({ positions, index: node.geometry.index?.array, albedo })
	})
	return surfaces
}
