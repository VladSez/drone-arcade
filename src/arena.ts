import { Box3, Ray, Vector3 } from 'three'

import type { Run } from './simulation.ts'

export const COVER = [
	[-6, 8, 3, 2.1, 2],
	[4, 6, 2, 1.35, 2],
	[-3, -2, 2.6, 1.45, 2],
	[6, -6, 3, 2, 2],
	[-7, -11, 3, 1.4, 2],
	[2, -13, 2, 1.4, 2],
	[-11, 0, 2, 2.6, 10],
	[11, 10, 2, 2.6, 9],
] as const
/** Power boxes A and B, mounted on opposite walls. */
export const SWITCHES = [
	new Vector3(-11.4, 1.45, -8),
	new Vector3(11.4, 1.45, 0),
]
// Four planks sit on the wooden crates. The long wagons have no lid.
export const LID_HEIGHT = 0.076
/** Everything solid on the floor: the crates, wagons and power boxes. */
export const OBSTACLES = [
	...COVER.map(
		([x, z, w, h, d]) =>
			new Box3(
				new Vector3(x - w / 2, 0, z - d / 2),
				new Vector3(x + w / 2, d > 5 ? h : h + LID_HEIGHT, z + d / 2),
			),
	),
	...SWITCHES.map(
		({ x, z }) =>
			new Box3(
				new Vector3(x < 0 ? -12 : 11.12, 0, z - 0.53),
				new Vector3(x < 0 ? -11.12 : 12, 2.19, z + 0.53),
			),
	),
]
/** Light shipping boxes on the plank lids. They never obstruct a walking route. */
export const BOX_SIZE = new Vector3(0.82, 0.62, 0.68)
export const SHIPPING_BOXES = [
	[1, -0.44, 0.52],
	[1, 0.44, -0.2],
	[0, 0.85, 0.42],
	[2, -0.6, 0.44],
	[2, 0.54, -0.4],
	[3, -0.88, 0.42],
	[4, 0.77, -0.42],
	[5, -0.41, 0.4],
].map(([index, dx, dz]) => {
	const [x, z] = COVER[index]
	const center = new Vector3(
		x + dx,
		OBSTACLES[index].max.y + BOX_SIZE.y / 2,
		z + dz,
	)
	return new Box3().setFromCenterAndSize(center, BOX_SIZE)
})

// Shots also stop at the steel edges and projecting braces on the front and
// back faces. The floor beside them is open, so the light bake must not use these.
const SOLID_SURFACES = OBSTACLES.map((bounds, i) =>
	i < COVER.length
		? bounds.clone().expandByVector(new Vector3(0.06, 0, 0.1))
		: bounds,
)
const ROOM = new Box3(new Vector3(-12, 0, -18), new Vector3(12, 10, 18))

export function distanceToCover(ray: Ray, solids = OBSTACLES) {
	const point = new Vector3()
	let distance = ray.intersectBox(ROOM, point)
		? point.distanceTo(ray.origin)
		: Infinity
	for (const box of solids) {
		if (ray.intersectBox(box, point))
			distance = Math.min(distance, point.distanceTo(ray.origin))
	}
	return distance
}

/** Resolve the first solid surface before removing any boxes hit by this shell.
 * Wreckage lighter than `minMass` kilograms is ignored.
 */
export function coverHit(ray: Ray, run: Run, minMass = 0) {
	let distance = SOLID_SURFACES.some((box) => box.containsPoint(ray.origin))
		? 0
		: distanceToCover(ray, SOLID_SURFACES)
	let box: Box3 | undefined
	const point = new Vector3()
	for (const candidate of run.boxes) {
		if (candidate.containsPoint(ray.origin))
			return { distance: 0, box: candidate, piece: undefined }
		if (!ray.intersectBox(candidate, point)) continue
		const range = point.distanceTo(ray.origin)
		if (range >= distance) continue
		distance = range
		box = candidate
	}
	const hit = run.debris.pick(ray, distance, minMass)
	return { ...hit, box: hit.piece ? undefined : box }
}

type Point = { x: number; y: number; z: number }
const sight = new Ray()
const crossing = new Vector3()
/** True when no crate, wagon or power box stands between two points. */
export function clearPath(from: Point, to: Point) {
	sight.origin.set(from.x, from.y, from.z)
	sight.direction.set(to.x - from.x, to.y - from.y, to.z - from.z)
	const length = sight.direction.length()
	sight.direction.normalize()
	return !OBSTACLES.some(
		(box) =>
			sight.intersectBox(box, crossing) &&
			crossing.distanceTo(sight.origin) < length - 0.05,
	)
}

const ROBOT_RADIUS = 0.36
const probe = new Vector3()
function blocked(x: number, z: number, margin: number) {
	if (Math.abs(x) > 11.4 || Math.abs(z) > 17.4) return true
	probe.set(x, 0.5, z)
	return OBSTACLES.some((box) => box.distanceToPoint(probe) < margin)
}

/** Walk along the floor, sliding past anything in the way. */
export function slide(position: Vector3, x: number, z: number) {
	if (!blocked(position.x + x, position.z, ROBOT_RADIUS)) position.x += x
	if (!blocked(position.x, position.z + z, ROBOT_RADIUS)) position.z += z
}

/** True when a robot can run straight to a point without clipping a crate. */
export function openGround(from: Vector3, to: Vector3) {
	const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.2)
	for (let i = 1; i < steps; i++) {
		const t = i / steps
		const x = from.x + (to.x - from.x) * t
		const z = from.z + (to.z - from.z) * t
		// Stay wider than the collision margin, or a robot can wedge on a corner.
		if (blocked(x, z, 0.41)) return false
	}
	return true
}

const CELL = 0.5
const COLUMNS = 48
const ROWS = 72
const WALKABLE = Array.from(
	{ length: COLUMNS * ROWS },
	(_, i) =>
		!blocked(
			((i % COLUMNS) + 0.5) * CELL - 12,
			(Math.floor(i / COLUMNS) + 0.5) * CELL - 18,
			0.42,
		),
)
const NEIGHBOURS = [-1, 0, 1].flatMap((dz) =>
	[-1, 0, 1].filter((dx) => dx || dz).map((dx) => ({ dx, dz })),
)
function cell(position: Vector3) {
	const column = Math.floor((position.x + 12) / CELL)
	const row = Math.floor((position.z + 18) / CELL)
	return {
		column: Math.min(COLUMNS - 1, Math.max(0, column)),
		row: Math.min(ROWS - 1, Math.max(0, row)),
	}
}
let fieldTarget = -1
let field = new Float32Array(COLUMNS * ROWS)

/** Flood distances out from the player once per cell. Every robot shares the result. */
function distanceField(target: Vector3) {
	const { column, row } = cell(target)
	const start = row * COLUMNS + column
	if (start === fieldTarget) return field
	fieldTarget = start
	field = new Float32Array(COLUMNS * ROWS).fill(Infinity)
	field[start] = 0
	let edge = [start]
	while (edge.length) {
		const next: number[] = []
		for (const index of edge) {
			const x = index % COLUMNS
			const z = Math.floor(index / COLUMNS)
			for (const { dx, dz } of NEIGHBOURS) {
				const column = x + dx
				const row = z + dz
				if (column < 0 || row < 0 || column >= COLUMNS || row >= ROWS) continue
				const other = row * COLUMNS + column
				// Do not cut a corner between two blocked cells.
				if (
					!WALKABLE[other] ||
					(dx &&
						dz &&
						(!WALKABLE[z * COLUMNS + column] || !WALKABLE[row * COLUMNS + x]))
				)
					continue
				const distance = field[index] + Math.hypot(dx, dz)
				if (distance >= field[other] - 0.001) continue
				field[other] = distance
				next.push(other)
			}
		}
		edge = next
	}
	return field
}

/** Direction of the next step towards a target, around any cover. */
export function heading(from: Vector3, to: Vector3, out: Vector3) {
	if (openGround(from, to)) return out.subVectors(to, from).setY(0).normalize()
	const distances = distanceField(to)
	const { column, row } = cell(from)
	let best = Infinity
	out.set(0, 0, 0)
	for (const { dx, dz } of NEIGHBOURS) {
		const x = column + dx
		const z = row + dz
		if (x < 0 || z < 0 || x >= COLUMNS || z >= ROWS) continue
		const distance = distances[z * COLUMNS + x]
		if (distance >= best) continue
		if (dx && dz) {
			const shortcut =
				WALKABLE[row * COLUMNS + x] && WALKABLE[z * COLUMNS + column]
			if (!shortcut) continue
		}
		best = distance
		out.set((x + 0.5) * CELL - 12 - from.x, 0, (z + 0.5) * CELL - 18 - from.z)
	}
	return out.normalize()
}

/** Gaps in the roof above clear floor. */
export const LANDINGS = [
	[0, -15],
	[-3.4, -7],
	[3, -9.5],
	[8.6, -11],
	[0.5, -5],
	[8, -1.5],
	[-6.5, 1.5],
	[1, 2],
	[-8.5, 11.5],
	[-1, 9],
	[7, 9.5],
	[2, 15],
].map(([x, z]) => new Vector3(x, 0, z))
