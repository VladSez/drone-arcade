import * as T from 'three'
import { COPPER, FRAME, GRAPHITE, SLEEVE } from './drone.ts'
import { cylinder } from './models.ts'

type Point = [number, number, number]

const from = new T.Vector3()
const to = new T.Vector3()
const UP = new T.Vector3(0, 1, 0)

export function rod(
	parent: T.Object3D,
	material: T.Material,
	start: Point,
	end: Point,
	radius: number,
	segments = 14,
) {
	from.set(...start)
	to.set(...end)
	const length = from.distanceTo(to)
	const mesh = cylinder(parent, material, 0, 0, 0, radius, length, segments)
	mesh.position.copy(from).lerp(to, 0.5)
	mesh.quaternion.setFromUnitVectors(UP, to.sub(from).normalize())
	return mesh
}

/** A dark sleeve, a bright ram and collars at both ends. */
export function piston(
	parent: T.Object3D,
	start: Point,
	end: Point,
	radius: number,
	extension = 0.52,
) {
	const at = (t: number): Point => [
		T.MathUtils.lerp(start[0], end[0], t),
		T.MathUtils.lerp(start[1], end[1], t),
		T.MathUtils.lerp(start[2], end[2], t),
	]
	rod(parent, GRAPHITE, start, at(extension), radius)
	rod(parent, FRAME, at(extension - 0.05), end, radius * 0.52)
	rod(parent, FRAME, at(extension - 0.035), at(extension + 0.02), radius * 1.22)
	rod(parent, COPPER, at(0.06), at(0.1), radius * 1.12)
	for (const point of [start, end]) {
		const eye = cylinder(
			parent,
			SLEEVE,
			...point,
			radius * 1.05,
			radius * 2.2,
			12,
		)
		eye.rotation.z = Math.PI / 2
	}
}

/** Bearing housing with a bolted cap on each side. */
export function bearing(
	parent: T.Object3D,
	x: number,
	y: number,
	z: number,
	radius: number,
	width: number,
) {
	for (const [material, r, w] of [
		[GRAPHITE, radius, width],
		[FRAME, radius * 0.82, width * 1.14],
		[SLEEVE, radius * 0.56, width * 1.2],
		[FRAME, radius * 0.27, width * 1.3],
	] as const)
		cylinder(parent, material, x, y, z, r, w, 28).rotation.z = Math.PI / 2
	for (let i = 0; i < 6; i++) {
		const angle = (i * Math.PI) / 3
		cylinder(
			parent,
			GRAPHITE,
			x,
			y + Math.sin(angle) * radius * 0.69,
			z + Math.cos(angle) * radius * 0.69,
			radius * 0.09,
			width * 1.2,
			6,
		).rotation.z = Math.PI / 2
	}
}

const reach = new T.Vector3()
const side = new T.Vector3()
const elbow = new T.Vector3()
const basis = new T.Matrix4()
const xAxis = new T.Vector3()
const yAxis = new T.Vector3()
const zAxis = new T.Vector3()
const inverse = new T.Quaternion()

function point(object: T.Object3D, direction: T.Vector3, hint: T.Vector3) {
	yAxis.copy(direction).negate().normalize()
	zAxis.copy(hint).addScaledVector(yAxis, -hint.dot(yAxis)).normalize()
	xAxis.crossVectors(yAxis, zAxis)
	object.quaternion.setFromRotationMatrix(basis.makeBasis(xAxis, yAxis, zAxis))
}

/**
 * Place a two-part limb so its end meets a target in the parent's space.
 * Both parts are modelled hanging down from their joint. The knee points to the pole.
 */
export function bend(
	upper: T.Object3D,
	lower: T.Object3D,
	target: T.Vector3,
	a: number,
	b: number,
	pole: T.Vector3,
) {
	reach.subVectors(target, upper.position)
	const length = T.MathUtils.clamp(
		reach.length(),
		Math.abs(a - b) + 0.02,
		(a + b) * 0.998,
	)
	reach.normalize()
	side.copy(pole).addScaledVector(reach, -pole.dot(reach)).normalize()
	const cosine = (a * a + length * length - b * b) / (2 * a * length)
	elbow
		.copy(reach)
		.multiplyScalar(cosine * a)
		.addScaledVector(side, Math.sqrt(Math.max(0, 1 - cosine * cosine)) * a)
	reach.multiplyScalar(length).sub(elbow)
	point(upper, elbow, pole)
	inverse.copy(upper.quaternion).invert()
	const hint = side.copy(pole).applyQuaternion(inverse)
	point(lower, reach.applyQuaternion(inverse), hint)
}

/** Keep a foot flat under a bent limb, with an optional roll onto the toe. */
export function level(
	foot: T.Object3D,
	upper: T.Object3D,
	lower: T.Object3D,
	roll = 0,
) {
	foot.quaternion
		.copy(upper.quaternion)
		.multiply(lower.quaternion)
		.invert()
		.multiply(inverse.setFromAxisAngle(xAxis.set(1, 0, 0), roll))
}
