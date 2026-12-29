import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
	mergeGeometries,
	mergeVertices,
} from 'three/addons/utils/BufferGeometryUtils.js'

const BOX = new T.BoxGeometry()

export function box(
	parent: T.Object3D,
	material: T.Material,
	x: number,
	y: number,
	z: number,
	w: number,
	h: number,
	d: number,
	bevel = 0,
) {
	const mesh = new T.Mesh(
		bevel ? new RoundedBoxGeometry(w, h, d, 2, bevel) : BOX,
		material,
	)
	if (!bevel) mesh.scale.set(w, h, d)
	mesh.position.set(x, y, z)
	parent.add(mesh)
	return mesh
}

export function cylinder(
	parent: T.Object3D,
	material: T.Material,
	x: number,
	y: number,
	z: number,
	r: number,
	length: number,
	segments = 32,
) {
	const mesh = new T.Mesh(
		new T.CylinderGeometry(r, r, length, segments),
		material,
	)
	mesh.position.set(x, y, z)
	parent.add(mesh)
	return mesh
}

/**
 * Lay textures over a model at one scale, in metres, so detail does not stretch
 * on long parts. Rounded edges are marked for wear. Run it before `combine`.
 */
export function unwrap(group: T.Group, material: T.Material, tile = 0.2) {
	const position = new T.Vector3()
	const normal = new T.Vector3()
	for (const mesh of group.children) {
		if (!(mesh instanceof T.Mesh) || mesh.material !== material) continue
		const rounded = mesh.geometry instanceof RoundedBoxGeometry
		const geometry: T.BufferGeometry = mesh.geometry.index
			? mesh.geometry.toNonIndexed()
			: mesh.geometry.clone()
		mesh.updateMatrix()
		const { position: points, normal: normals } = geometry.attributes
		const uv = new Float32Array(points.count * 2)
		const edge = new Float32Array(points.count)
		const turned = new T.Matrix3().getNormalMatrix(mesh.matrix)
		for (let i = 0; i < points.count; i += 3) {
			// Project each triangle from the side it faces most directly.
			const facing = new T.Vector3()
			for (let j = i; j < i + 3; j++) {
				normal.fromBufferAttribute(normals, j)
				const flat = Math.max(...normal.toArray().map(Math.abs))
				edge[j] = rounded ? Math.min(1, (1 - flat) * 4) : 0
				facing.add(normal.applyMatrix3(turned).normalize())
			}
			const [x, y, z] = facing.toArray().map(Math.abs)
			for (let j = i; j < i + 3; j++) {
				position.fromBufferAttribute(points, j).applyMatrix4(mesh.matrix)
				const along = z > x && z > y ? position.x : position.z
				const across = y > x && y > z ? position.x : position.y
				uv[j * 2] = along / tile
				uv[j * 2 + 1] = across / tile
			}
		}
		geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
		geometry.setAttribute('edge', new T.BufferAttribute(edge, 1))
		mesh.geometry = geometry
	}
}

/** Batch stationary parts within a model while keeping moving parts separate. */
export function combine(group: T.Group, weld = false) {
	const parts = new Map<T.Material, T.BufferGeometry[]>()
	for (const mesh of [...group.children]) {
		if (!(mesh instanceof T.Mesh) || Array.isArray(mesh.material)) continue
		const geometry = mesh.geometry.index
			? mesh.geometry.toNonIndexed()
			: mesh.geometry.clone()
		mesh.updateMatrix()
		geometry.applyMatrix4(mesh.matrix)
		const list = parts.get(mesh.material) ?? []
		list.push(geometry)
		parts.set(mesh.material, list)
		group.remove(mesh)
	}
	for (const [material, geometries] of parts) {
		const merged = mergeGeometries(geometries)
		// Sharing vertices takes longer to load, but moving parts draw faster.
		const mesh = new T.Mesh(weld ? mergeVertices(merged) : merged, material)
		mesh.castShadow = true
		mesh.receiveShadow = true
		group.add(mesh)
	}
}

function glowMap() {
	const canvas = document.createElement('canvas')
	canvas.width = canvas.height = 128
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas unavailable')
	const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
	gradient.addColorStop(0, '#fff')
	gradient.addColorStop(0.13, '#fffa')
	gradient.addColorStop(0.42, '#fff3')
	gradient.addColorStop(1, '#fff0')
	ctx.fillStyle = gradient
	ctx.fillRect(0, 0, 128, 128)
	return new T.CanvasTexture(canvas)
}
const GLOW = glowMap()

export function glow(
	parent: T.Object3D,
	color: number,
	size: number,
	x: number,
	y: number,
	z: number,
) {
	const sprite = new T.Sprite(
		new T.SpriteMaterial({
			map: GLOW,
			color,
			blending: T.AdditiveBlending,
			depthWrite: false,
			transparent: true,
		}),
	)
	sprite.position.set(x, y, z)
	sprite.scale.setScalar(size)
	parent.add(sprite)
	return sprite
}

export function ring(
	parent: T.Object3D,
	material: T.Material,
	x: number,
	y: number,
	z: number,
	radius: number,
	thickness: number,
) {
	const mesh = new T.Mesh(
		new T.TorusGeometry(radius, thickness, 8, 40),
		material,
	)
	mesh.position.set(x, y, z)
	parent.add(mesh)
	return mesh
}

export function line(
	parent: T.Object3D,
	material: T.Material,
	points: [number, number, number][],
	radius: number,
) {
	const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
	parent.add(
		new T.Mesh(
			new T.TubeGeometry(path, points.length * 4, radius, 6),
			material,
		),
	)
}
