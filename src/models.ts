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

/** Batch stationary parts within a model while keeping moving parts separate. */
type Outline = [number, number][]
/** A cut and beveled plate, centred on its thickness. `warp` can taper it.
 * The `edge` attribute marks the bevels, where paint wears through first.
 */
export function plate(
	parent: T.Object3D,
	material: T.Material,
	outline: Outline,
	depth: number,
	bevel = 0.005,
	warp?: (point: T.Vector3) => void,
) {
	const geometry = new T.ExtrudeGeometry(
		new T.Shape(outline.map(([x, y]) => new T.Vector2(x, y))),
		{
			depth: depth - bevel * 2,
			bevelThickness: bevel,
			bevelSize: bevel,
			bevelOffset: -bevel,
			bevelSegments: 2,
		},
	)
	geometry.translate(0, 0, bevel - depth / 2)
	const { position, normal, uv } = geometry.attributes
	const edge = new Float32Array(position.count)
	const point = new T.Vector3()
	for (let i = 0; i < position.count; i++) {
		const facing = Math.abs(normal.getZ(i))
		edge[i] = facing > 0.05 && facing < 0.97 ? 1 : 0
		// The outline is in metres. Repeat the paint every 45 cm.
		uv.setXY(i, uv.getX(i) * 2.2, uv.getY(i) * 2.2)
		if (warp) {
			warp(point.fromBufferAttribute(position, i))
			position.setXYZ(i, point.x, point.y, point.z)
		}
	}
	geometry.setAttribute('edge', new T.BufferAttribute(edge, 1))
	if (warp) geometry.computeVertexNormals()
	const mesh = new T.Mesh(geometry, material)
	parent.add(mesh)
	return mesh
}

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
		// Plain shapes can share a material with beveled plates.
		if (geometries.some((geometry) => geometry.hasAttribute('edge')))
			for (const geometry of geometries)
				if (!geometry.hasAttribute('edge'))
					geometry.setAttribute(
						'edge',
						new T.BufferAttribute(
							new Float32Array(geometry.attributes.position.count),
							1,
						),
					)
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
