import { Box3, Ray, Vector3 } from 'three'

import type { Impact } from './ground.ts'
import type { Run } from './simulation.ts'

const CRATE_LAYOUT = [
	[-6, 8, 3, 2.1, 2],
	[4, 6, 2, 1.35, 2],
	[-3, -2, 2.6, 1.45, 2],
	[6, -6, 3, 2, 2],
	[-7, -11, 3, 1.4, 2],
	[2, -13, 2, 1.4, 2],
] as const
export const WAGONS = [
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
function floorBox(x: number, z: number, w: number, h: number, d: number) {
	return new Box3(
		new Vector3(x - w / 2, 0, z - d / 2),
		new Vector3(x + w / 2, h, z + d / 2),
	)
}
const CRATES = CRATE_LAYOUT.map(([x, z, w, h, d]) =>
	floorBox(x, z, w, h + LID_HEIGHT, d),
)
export const FIXED_OBSTACLES = [
	...WAGONS.map(([x, z, w, h, d]) => floorBox(x, z, w, h, d)),
	...SWITCHES.map(
		({ x, z }) =>
			new Box3(
				new Vector3(x < 0 ? -12 : 11.12, 0, z - 0.53),
				new Vector3(x < 0 ? -11.12 : 12, 2.19, z + 0.53),
			),
	),
]
/** Full footprints in the untouched depot. In play, use run.obstacles. */
export const OBSTACLES = [...CRATES, ...FIXED_OBSTACLES]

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
	const [x, z] = CRATE_LAYOUT[index]
	const center = new Vector3(
		x + dx,
		CRATES[index].max.y + BOX_SIZE.y / 2,
		z + dz,
	)
	return new Box3().setFromCenterAndSize(center, BOX_SIZE)
})

// Each crate has two independently supported halves. The same bounds identify
// a section for walking, shots, rendering and loose debris.
export const SECTIONS = CRATES.flatMap((crate) => {
	const middle = (crate.min.x + crate.max.x) / 2
	const left = crate.clone()
	const right = crate.clone()
	left.max.x = right.min.x = middle
	return [left, right]
})
export const FLOOR_SOLIDS = [...FIXED_OBSTACLES, ...SECTIONS]

// A solid shotgun hit, three rifle rounds or one dive breaks a fresh section.
export const SECTION_STRENGTH = 9

export function intactBoxes() {
	const boxes = new Map<Box3, number>()
	for (const section of SECTIONS) boxes.set(section, SECTION_STRENGTH)
	for (const box of SHIPPING_BOXES) boxes.set(box, 1)
	return boxes
}

/** Apply a whole impact after tracing the shell against the intact cover. */
export function damageBox(run: Run, box: Box3, impact: Impact, damage: number) {
	const strength = run.boxes.get(box)
	if (strength === undefined) return
	if (strength > damage) {
		run.boxes.set(box, strength - damage)
		return
	}
	run.boxes.delete(box)
	run.smashed.set(box, impact)
	if (!SECTIONS.includes(box)) return
	run.obstacles = run.obstacles.filter((solid) => solid !== box)
	for (const load of SHIPPING_BOXES) {
		const center = load.getCenter(new Vector3())
		if (!box.containsPoint(center.setY(box.max.y))) continue
		if (run.boxes.delete(load))
			run.smashed.set(load, { point: center, direction: impact.direction })
	}
}

/** How far an exploding drone breaks wood, in metres. */
const BLAST_RADIUS = 1
/** Break every wooden box close to an explosion. */
export function blastBoxes(run: Run, center: Vector3) {
	const near = [...run.boxes.keys()].filter(
		(box) => box.distanceToPoint(center) < BLAST_RADIUS,
	)
	for (const box of near) {
		const direction = box.getCenter(new Vector3()).sub(center).normalize()
		const point = box.clampPoint(center, new Vector3())
		damageBox(run, box, { point, direction }, SECTION_STRENGTH)
	}
}

// Steel edges and braces project beyond the walkable footprint. Keep the
// centre seam flush so a shot just inside the opening passes through.
const FIXED_SURFACES = FIXED_OBSTACLES.map((bounds, index) =>
	index < WAGONS.length
		? bounds.clone().expandByVector(new Vector3(0.06, 0, 0.1))
		: bounds,
)
const SECTION_SURFACES = new Map(
	SECTIONS.map((section, i) => {
		const face = section.clone().expandByVector(new Vector3(0, 0, 0.1))
		if (i % 2 === 0) face.min.x -= 0.06
		else face.max.x += 0.06
		return [section, face]
	}),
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
	let distance = FIXED_SURFACES.some((box) => box.containsPoint(ray.origin))
		? 0
		: distanceToCover(ray, FIXED_SURFACES)
	let box: Box3 | undefined
	const point = new Vector3()
	for (const candidate of run.boxes.keys()) {
		const surface = SECTION_SURFACES.get(candidate) ?? candidate
		if (surface.containsPoint(ray.origin))
			return { distance: 0, box: candidate, piece: undefined }
		if (!ray.intersectBox(surface, point)) continue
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
export function clearPath(from: Point, to: Point, obstacles: Box3[]) {
	sight.origin.set(from.x, from.y, from.z)
	sight.direction.set(to.x - from.x, to.y - from.y, to.z - from.z)
	const length = sight.direction.length()
	sight.direction.normalize()
	return !obstacles.some(
		(box) =>
			sight.intersectBox(box, crossing) &&
			crossing.distanceTo(sight.origin) < length - 0.05,
	)
}

const ROBOT_RADIUS = 0.36
const probe = new Vector3()
function blocked(x: number, z: number, margin: number, obstacles: Box3[]) {
	if (Math.abs(x) > 11.4 || Math.abs(z) > 17.4) return true
	probe.set(x, 0.5, z)
	return obstacles.some((box) => box.distanceToPoint(probe) < margin)
}

/** Walk along the floor, sliding past anything in the way. */
export function slide(
	obstacles: Box3[],
	position: Vector3,
	x: number,
	z: number,
) {
	if (!blocked(position.x + x, position.z, ROBOT_RADIUS, obstacles))
		position.x += x
	if (!blocked(position.x, position.z + z, ROBOT_RADIUS, obstacles))
		position.z += z
}

/** True when a robot can run straight to a point without clipping a crate. */
export function openGround(from: Vector3, to: Vector3, obstacles = OBSTACLES) {
	const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.2)
	for (let i = 1; i < steps; i++) {
		const t = i / steps
		const x = from.x + (to.x - from.x) * t
		const z = from.z + (to.z - from.z) * t
		// Stay wider than the collision margin, or a robot can wedge on a corner.
		if (blocked(x, z, 0.41, obstacles)) return false
	}
	return true
}

/** A body touching a crate within this distance along its path hits it head on. */
const HEAD_ON = 0.7
const path = new Ray()
/** The half of a wooden crate that stands first in a robot's way.
 * `stride` is how far the robot moves before the next check.
 */
export function crateAhead(
	run: Run,
	from: Vector3,
	direction: Vector3,
	stride = 0,
) {
	path.origin.copy(from).setY(0.5)
	path.direction.copy(direction).setY(0).normalize()
	let distance = Infinity
	let box: Box3 | undefined
	for (const solid of run.obstacles) {
		if (!path.intersectBox(solid, crossing)) continue
		const range = crossing.distanceTo(path.origin)
		if (range >= distance) continue
		distance = range
		box = solid
	}
	if (!box || !run.boxes.has(box)) return
	const gap = Math.max(0, distance - HEAD_ON)
	const front = from.clone().addScaledVector(path.direction, gap)
	return {
		box,
		distance,
		/** Whether the robot fits through to the face of the crate. */
		reachable: openGround(from, front, run.obstacles),
		touching:
			distance < HEAD_ON + stride &&
			box.distanceToPoint(path.origin) < ROBOT_RADIUS + stride,
	}
}

const CELL = 0.5
const COLUMNS = 48
const ROWS = 72
function walkableCells(obstacles: Box3[]) {
	return Array.from(
		{ length: COLUMNS * ROWS },
		(_, i) =>
			!blocked(
				((i % COLUMNS) + 0.5) * CELL - 12,
				(Math.floor(i / COLUMNS) + 0.5) * CELL - 18,
				0.42,
				obstacles,
			),
	)
}
let fieldObstacles = FLOOR_SOLIDS
let walkable = walkableCells(fieldObstacles)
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
function distanceField(target: Vector3, obstacles: Box3[]) {
	// A section breaking changes the shortest route even for a stationary target.
	if (fieldObstacles !== obstacles) {
		fieldObstacles = obstacles
		walkable = walkableCells(obstacles)
		fieldTarget = -1
	}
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
					!walkable[other] ||
					(dx &&
						dz &&
						(!walkable[z * COLUMNS + column] || !walkable[row * COLUMNS + x]))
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
export function heading(
	from: Vector3,
	to: Vector3,
	out: Vector3,
	obstacles = FLOOR_SOLIDS,
) {
	if (openGround(from, to, obstacles))
		return out.subVectors(to, from).setY(0).normalize()
	const distances = distanceField(to, obstacles)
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
				walkable[row * COLUMNS + x] && walkable[z * COLUMNS + column]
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
