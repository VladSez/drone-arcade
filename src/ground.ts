import { MathUtils, Ray, Sphere, Vector3 } from 'three'
import {
	LANDINGS,
	SECTION_STRENGTH,
	coverHit,
	crateAhead,
	damageBox,
	heading,
	openGround,
	slide,
} from './arena.ts'
import type { Drone, Run } from './simulation.ts'

const DROP_HEIGHT = 7.4
export const MUZZLE_HEIGHT = 1.42
const LOCK_TIME = 0.27
export const AIM_TIME = 1.15
export const HOUND_HEALTH = 4
export const SENTINEL_HEALTH = 28
/** Size of a sentinel against the original model, for its looks and hit volumes.
 * It fires from the hip, so the same crates still stop its rounds.
 */
export const SENTINEL_SCALE = 1.2
/** Size of a hound against the original model, for its looks and hit volumes. */
export const HOUND_SCALE = 1.3
/** The jaws sit further forward on a bigger hound, so it bites from further away. */
const BITE_REACH = 0.2 + 0.58 * HOUND_SCALE
const HOUND_SPEED = 5.3
const LEAP_TIME = 0.5
/** A hound this close to a crate leaps at it to reach a player behind it. */
const SMASH_RANGE = 2.2
/** A bite or a crash slows a leap below this, so each leap breaks one half. */
const SMASH_SPEED = 4
/** Cover this close to the player counts as a hiding place worth shooting. */
const HIDING_RANGE = 2.5
/** Feet this high clear a leaping hound's jaws. */
const BITE_HEIGHT = 0.45

const PACING = {
	Rookie: { rate: 0.82, bite: 12, round: 6 },
	Normal: { rate: 1, bite: 20, round: 11 },
	Veteran: { rate: 1.16, bite: 30, round: 16 },
} as const

export type Zone =
	| 'head'
	| 'chest'
	| 'leftHand'
	| 'rightHand'
	| 'leftArm'
	| 'rightArm'
	| 'leftLeg'
	| 'rightLeg'
	| 'leftRear'
	| 'rightRear'
export type Impact = { point: Vector3; direction: Vector3 }

type Body = {
	broken: Set<Zone>
	velocity: Vector3
	impact?: Impact & { zone: Zone }
	/** Contact point on the floor. */
	position: Vector3
	yaw: number
	/**
	 * Metres walked, counted slower at a gallop, where each stride covers more
	 * ground. The model and footstep sounds share it, so feet do not slide.
	 */
	travel: number
	speed: number
	fall: number
	timer: number
	health: number
	flank: number
	/** Multiply its speed and the damage it does. Both default to 1. */
	pace?: number
	power?: number
	/** Seconds it stands and watches the player before it first attacks. */
	wait?: number
}
export type Hound = Body & {
	kind: 'hound'
	state: 'drop' | 'chase' | 'crouch' | 'leap' | 'recover' | 'dead'
	leap: Vector3
	bitten: boolean
}
export type Sentinel = Body & {
	kind: 'sentinel'
	state: 'drop' | 'land' | 'walk' | 'aim' | 'burst' | 'stagger' | 'dead'
	aim: Vector3
	rounds: number
	barrel?: Vector3
	/** World-space volumes from the most recently displayed pose. */
	targets?: { center: Vector3; radius: number; zone: Zone; damage: number }[]
}
export type Robot = Hound | Sentinel
export type RobotEvent = {
	type: 'land' | 'step' | 'crouch' | 'leap' | 'bite' | 'aim' | 'shot' | 'down'
	robot: Robot
	/** Where a round stopped, and whether it stopped in the player. */
	from?: Vector3
	end?: Vector3
	hit?: boolean
}

const offset = new Vector3()
const step = new Vector3()

export function emit(run: Run, event: RobotEvent) {
	run.events.push(event)
	// Tests can run without a view to drain the queue.
	if (run.events.length > 64) run.events.shift()
}

export function robots(run: Run): Robot[] {
	return [...run.hounds, ...run.sentinels]
}

/** Drop in from the roof, far enough away for the player to react. */
export function drop(run: Run, kind: Robot['kind'], index: number) {
	const ideal = kind === 'hound' ? 11 : 13
	const taken = robots(run)
	const [spot] = LANDINGS.filter((place) =>
		taken.every((robot) => robot.position.distanceTo(place) > 2),
	).sort((a, b) => {
		const score = (place: Vector3) => {
			offset.subVectors(place, run.player).setY(0)
			// Alternate sides, so a pair comes from two directions.
			const side = (index % 2 ? -1 : 1) * Math.sign(place.x || 1)
			return Math.abs(offset.length() - ideal) - side * 0.8
		}
		return score(a) - score(b)
	})
	const body = {
		broken: new Set<Zone>(),
		velocity: new Vector3(),
		position: spot.clone().setY(DROP_HEIGHT + index * 1.6),
		yaw: Math.atan2(run.player.x - spot.x, run.player.z - spot.z),
		travel: index * 0.4,
		speed: 0,
		fall: 0,
		timer: 0,
		flank: index % 2 ? -1 : 1,
	}
	if (kind === 'hound')
		run.hounds.push({
			...body,
			kind,
			state: 'drop',
			health: HOUND_HEALTH,
			leap: new Vector3(),
			bitten: false,
		})
	else
		run.sentinels.push({
			...body,
			kind,
			state: 'drop',
			health: SENTINEL_HEALTH,
			aim: run.player.clone(),
			rounds: 0,
		})
}

function enter<R extends Robot>(robot: R, state: R['state']) {
	robot.state = state
	robot.timer = 0
}

function turn(robot: Robot, direction: Vector3, amount: number) {
	const target = Math.atan2(direction.x, direction.z)
	const difference = MathUtils.euclideanModulo(
		target - robot.yaw + Math.PI,
		Math.PI * 2,
	)
	const error = difference - Math.PI
	robot.yaw += MathUtils.clamp(error, -amount, amount)
	return Math.abs(error)
}

/** Stand still and face the player. */
function watch(robot: Robot, towards: Vector3, dt: number) {
	robot.speed = MathUtils.damp(robot.speed, 0, 10, dt)
	turn(robot, towards, dt * 3.4)
}

function falling(run: Run, robot: Robot, dt: number) {
	robot.fall += 9.81 * dt
	robot.position.y -= robot.fall * dt
	if (robot.position.y > 0) return true
	robot.position.y = 0
	emit(run, { type: 'land', robot })
	return false
}

/** How much longer a hound's stride gets as it speeds up to a gallop. */
export function stretch(speed: number) {
	return 1 + 0.5 * MathUtils.clamp((speed - HOUND_SPEED) / 3.2, 0, 1)
}

export function limping(robot: Robot) {
	return (
		robot.broken.has('leftLeg') ||
		robot.broken.has('rightLeg') ||
		robot.broken.has('leftRear') ||
		robot.broken.has('rightRear')
	)
}

function walk(
	run: Run,
	robot: Robot,
	speed: number,
	dt: number,
	x: number,
	z: number,
) {
	const before = robot.position.clone()
	if (limping(robot)) speed *= 0.54
	robot.speed = MathUtils.damp(robot.speed, speed, 7, dt)
	slide(
		run.obstacles,
		robot.position,
		x * robot.speed * dt,
		z * robot.speed * dt,
	)
	const scale = robot.kind === 'hound' ? HOUND_SCALE : SENTINEL_SCALE
	const space = 0.9 * scale
	for (const other of robots(run)) {
		if (other === robot) continue
		const gap = offset
			.subVectors(robot.position, other.position)
			.setY(0)
			.length()
		if (gap < space && gap > 0.001)
			slide(
				run.obstacles,
				robot.position,
				(offset.x / gap) * (space - gap) * 4 * dt,
				(offset.z / gap) * (space - gap) * 4 * dt,
			)
	}
	const stride = (robot.kind === 'hound' ? 0.55 : 0.74) * scale
	const previous = Math.floor(robot.travel / stride)
	const longer = robot.kind === 'hound' ? stretch(robot.speed) : 1
	robot.travel += robot.position.distanceTo(before) / longer
	if (Math.floor(robot.travel / stride) !== previous)
		emit(run, { type: 'step', robot })
}

export type Enemy = Robot['kind'] | 'drone'
export function hurt(run: Run, damage: number, enemy: Enemy) {
	if (!run.health) return
	run.health = Math.max(0, run.health - damage)
	if (!run.health) run.killer = enemy
}

/** How fast the player is getting away from a hound, in metres a second. */
function escaping(run: Run, towards: Vector3, open: boolean) {
	// Behind cover there is no straight line, so any movement counts.
	if (!open) return run.velocity.length()
	const distance = Math.max(0.001, towards.length())
	return Math.max(0, run.velocity.dot(towards) / distance)
}

/** True when the player keeps still behind a wooden crate the hound can break. */
function hidingFrom(run: Run, hound: Hound, towards: Vector3) {
	// Chasing a running player around the crate is faster than breaking it.
	if (run.velocity.length() > 2) return false
	const crate = crateAhead(run, hound.position, towards)
	return Boolean(
		crate?.reachable &&
		crate.distance < SMASH_RANGE &&
		crate.box.distanceToPoint(chest(run)) < HIDING_RANGE &&
		crate.distance < towards.length(),
	)
}

function advanceHound(run: Run, hound: Hound, dt: number) {
	const rate = PACING[run.difficulty].rate * (hound.pace ?? 1)
	const bite = PACING[run.difficulty].bite * (hound.power ?? 1)
	hound.timer += dt
	const towards = new Vector3().subVectors(run.player, hound.position).setY(0)
	const distance = towards.length()
	if (hound.state === 'drop') {
		if (!falling(run, hound, dt)) enter(hound, 'recover')
		return
	}
	if (hound.state === 'recover') {
		hound.speed = MathUtils.damp(hound.speed, 0, 6, dt)
		slide(
			run.obstacles,
			hound.position,
			Math.sin(hound.yaw) * hound.speed * dt,
			Math.cos(hound.yaw) * hound.speed * dt,
		)
		if (hound.timer > 0.85 / rate) enter(hound, 'chase')
		return
	}
	if (hound.state === 'chase') {
		if (hound.wait) {
			watch(hound, towards, dt)
			return
		}
		const open = openGround(hound.position, run.player, run.obstacles)
		if (open) step.copy(towards).normalize()
		else heading(hound.position, run.player, step, run.obstacles)
		if (open && distance > 4) {
			// Approach on a curve so a pair cannot be hit with one lazy shot.
			const drift = hound.flank * Math.min(0.75, (distance - 4) * 0.11)
			const flank = offset
				.set(step.x + step.z * drift, 0, step.z - step.x * drift)
				.normalize()
			// Look a metre ahead so flanking cannot send us back behind a corner.
			const ahead = hound.position.clone().add(flank)
			if (
				openGround(hound.position, ahead, run.obstacles) &&
				openGround(ahead, run.player, run.obstacles)
			)
				step.copy(flank)
		}
		turn(hound, step, dt * 9)
		// An undamaged hound can outrun a sprinting player.
		const flight = escaping(run, towards, open)
		const speed = Math.max(HOUND_SPEED * rate, flight + 2.2 * rate)
		walk(run, hound, speed, dt, step.x, step.z)
		// Only one hound commits at a time.
		const busy = run.hounds.some(
			(other) => other.state === 'crouch' || other.state === 'leap',
		)
		const reachable =
			open && distance < (limping(hound) ? 2.45 : 3.7) - flight * 0.17
		if (!busy && (reachable || hidingFrom(run, hound, towards))) {
			enter(hound, 'crouch')
			emit(run, { type: 'crouch', robot: hound })
		}
		return
	}
	if (hound.state === 'crouch') {
		turn(hound, towards, dt * 8)
		const flight = escaping(run, towards, true)
		// Gather for the jump on the run instead of letting the target get away.
		if (flight > 1) {
			step.copy(towards).normalize()
			walk(run, hound, flight + 0.5, dt, step.x, step.z)
		} else hound.speed = MathUtils.damp(hound.speed, 0, 14, dt)
		if (hound.timer < 0.46 / rate) return
		// Commit to a point. Sidestepping after the jump starts still works.
		hound.leap
			.copy(towards)
			.addScaledVector(run.velocity, 0.12)
			.setY(0)
			.normalize()
			.multiplyScalar(limping(hound) ? 6 : 9.2 + flight * 0.5)
		hound.yaw = Math.atan2(hound.leap.x, hound.leap.z)
		hound.bitten = false
		enter(hound, 'leap')
		emit(run, { type: 'leap', robot: hound })
		return
	}
	const t = Math.min(1, hound.timer / LEAP_TIME)
	slide(run.obstacles, hound.position, hound.leap.x * dt, hound.leap.z * dt)
	hound.position.y = 4 * 0.62 * t * (1 - t)
	const stride = hound.leap.length() * dt
	const crate = crateAhead(run, hound.position, hound.leap, stride)
	if (crate?.touching && hound.leap.length() > SMASH_SPEED) {
		const direction = hound.leap.clone().normalize()
		const point = hound.position
			.clone()
			.setY(hound.position.y + 0.55 * HOUND_SCALE)
			.addScaledVector(direction, crate.distance)
		damageBox(run, crate.box, { point, direction }, SECTION_STRENGTH)
		// The crash takes the force out of the leap.
		hound.leap.multiplyScalar(0.25)
	}
	if (!hound.bitten && distance < BITE_REACH && run.lift < BITE_HEIGHT) {
		hound.bitten = true
		hound.leap.multiplyScalar(0.25)
		hurt(run, bite, 'hound')
		emit(run, { type: 'bite', robot: hound })
	}
	if (t === 1) {
		hound.position.y = 0
		hound.speed = hound.leap.length() * 0.45
		enter(hound, 'recover')
	}
}

type Stance = Pick<Sentinel, 'position' | 'yaw' | 'broken' | 'barrel'>

/** Estimate the raised rifle position before the aiming pose is available. */
export function muzzle(sentinel: Stance) {
	const { position, yaw } = sentinel
	const forward = 0.92
	const right = disarmed(sentinel, 'right') ? -0.12 : 0.12
	return new Vector3(
		position.x + Math.sin(yaw) * forward - Math.cos(yaw) * right,
		position.y + MUZZLE_HEIGHT,
		position.z + Math.cos(yaw) * forward + Math.sin(yaw) * right,
	)
}

function chest(run: Run) {
	return run.player.clone().setY(run.player.y - 0.38)
}

/** Both weapons stop at the nearest piece of scenery, wreckage or machine. */
export function shotHit(run: Run, ray: Ray, shooter?: Sentinel) {
	let { distance, box, piece } = coverHit(ray, run)
	let hit: Drone | undefined
	const point = new Vector3()
	for (const drone of run.drones) {
		ray.closestPointToPoint(drone.position, point)
		const range = point.distanceTo(ray.origin)
		if (range >= distance || range < 0.01) continue
		const delta = point.sub(drone.position).divideScalar(drone.size)
		if (delta.x ** 2 + delta.z ** 2 + (delta.y * 1.72) ** 2 > 1.15) continue
		distance = range
		hit = drone
	}
	let robot: Robot | undefined
	let damage = 0
	let zone: Zone = 'chest'
	for (const target of robots(run)) {
		if (target === shooter) continue
		const contact = strike(target, ray)
		if (contact.distance >= distance) continue
		distance = contact.distance
		damage = contact.damage
		zone = contact.zone
		robot = target
		hit = undefined
	}
	if (hit || robot) {
		box = undefined
		piece = undefined
	}
	return { distance, box, piece, robot, damage, zone, drone: hit }
}

/** Trace the stock-to-muzzle segment first. The barrel can extend beyond
 * a corner, or start inside a box when the sentinel is pressed against it.
 */
function riflePath(
	run: Run,
	sentinel: Sentinel,
	target: Vector3,
	sweep = 0,
	stance: Stance = sentinel,
) {
	const stock = stance.position.clone()
	stock.y += MUZZLE_HEIGHT
	const tip = stance.barrel ?? muzzle(stance)
	const barrel = tip.clone().sub(stock)
	const length = barrel.length()
	const bore = new Ray(stock, barrel.normalize())
	const obstruction = shotHit(run, bore, sentinel)
	if (obstruction.distance <= length)
		return { ray: bore, ...obstruction, blocked: true }

	const direction = target.clone().sub(tip).normalize()
	direction
		.add(new Vector3(-direction.z, 0, direction.x).multiplyScalar(sweep))
		.normalize()
	const ray = new Ray(tip, direction)
	return { ray, ...shotHit(run, ray, sentinel), blocked: false }
}

function clearShot(run: Run, sentinel: Sentinel, stance?: Stance) {
	const target = chest(run)
	const { ray, blocked, distance } = riflePath(run, sentinel, target, 0, stance)
	return !blocked && distance > ray.origin.distanceTo(target)
}

/** True when wood close to the player is all that stops the rifle. */
function hiddenByWood(run: Run, sentinel: Sentinel, stance?: Stance) {
	const target = chest(run)
	const { ray, box, distance } = riflePath(run, sentinel, target, 0, stance)
	return Boolean(
		box &&
		box.distanceToPoint(target) < HIDING_RANGE &&
		distance < ray.origin.distanceTo(target),
	)
}

/** Whether a walking sentinel could fire from here, or from a short step back.
 * It is judged as if already facing the player. Using the current yaw makes the
 * answer change with every turn, which traps the sentinel beside crates. The
 * space on both sides of the rifle allows for sway once it is raised.
 */
function roomToFire(
	run: Run,
	sentinel: Sentinel,
	towards: Vector3,
	retreat?: Vector3,
) {
	const { broken } = sentinel
	const position = sentinel.position.clone()
	if (retreat) position.addScaledVector(retreat, -0.3)
	const yaw = Math.atan2(towards.x, towards.z)
	return [-0.08, 0.08].every((sway) =>
		clearShot(run, sentinel, { position, yaw: yaw + sway, broken }),
	)
}

/** The laser, tracer and damage calculation all use this exact clipped segment. */
export function trace(run: Run, sentinel: Sentinel, sweep = 0) {
	const {
		ray,
		distance: reach,
		box,
		piece,
		blocked,
	} = riflePath(run, sentinel, sentinel.aim, sweep)
	const { origin, direction } = ray
	const feet = run.player.clone().setY(0.25 + run.lift)
	const head = run.player.clone().setY(1.72 + run.lift)
	const point = new Vector3()
	const miss = ray.distanceSqToSegment(feet, head, point)
	const distance = point.distanceTo(origin)
	const hit = !blocked && miss < 0.34 ** 2 && distance < reach
	return {
		from: origin,
		end: ray.at(hit ? distance : reach, new Vector3()),
		piece: hit ? undefined : piece,
		hit,
		box: hit ? undefined : box,
		direction,
	}
}

function advanceSentinel(run: Run, sentinel: Sentinel, dt: number) {
	const rate = PACING[run.difficulty].rate * (sentinel.pace ?? 1)
	const round = PACING[run.difficulty].round * (sentinel.power ?? 1)
	sentinel.timer += dt
	const towards = new Vector3()
		.subVectors(run.player, sentinel.position)
		.setY(0)
	const distance = towards.length()
	const { state } = sentinel
	if (state === 'drop') {
		if (!falling(run, sentinel, dt)) enter(sentinel, 'land')
		return
	}
	if (state === 'land' || state === 'stagger') {
		sentinel.speed = 0
		if (sentinel.timer > (state === 'land' ? 0.95 : 0.62))
			enter(sentinel, 'walk')
		return
	}
	if (state === 'walk') {
		if (sentinel.wait) {
			watch(sentinel, towards, dt)
			return
		}
		heading(sentinel.position, run.player, step, run.obstacles)
		const clear = roomToFire(run, sentinel, towards)
		// Hold a useful firing distance, and give ground when crowded, unless
		// backing away would put a crate in front of the rifle.
		let pace = !clear || distance > 6 ? 1.75 : 0
		if (clear && distance < 3 && roomToFire(run, sentinel, towards, step))
			pace = -0.9
		const ready = distance < 15 && sentinel.timer > 1.25 / rate
		// Between bursts it keeps walking around the crate. Then it stops to
		// shoot through the wood.
		const { position, broken } = sentinel
		const yaw = Math.atan2(towards.x, towards.z)
		const breach =
			!clear && ready && hiddenByWood(run, sentinel, { position, yaw, broken })
		if (breach) pace = 0
		const target = clear || breach ? towards : step
		const facing = turn(sentinel, target, dt * 3.4 * rate)
		if (facing < 1) walk(run, sentinel, pace * rate, dt, step.x, step.z)
		if ((clear || breach) && facing < 0.12 && ready) {
			sentinel.aim.copy(chest(run))
			// The beam starts beside the player and settles onto the body.
			sentinel.aim.x += Math.cos(sentinel.yaw) * sentinel.flank * 1.1
			sentinel.aim.z -= Math.sin(sentinel.yaw) * sentinel.flank * 1.1
			sentinel.aim.y -= 0.6
			enter(sentinel, 'aim')
			emit(run, { type: 'aim', robot: sentinel })
		}
		return
	}
	sentinel.speed = MathUtils.damp(sentinel.speed, 0, 10, dt)
	if (state === 'aim') {
		const duration = AIM_TIME / rate
		const locked = sentinel.timer > duration - LOCK_TIME
		if (!locked) {
			if (!clearShot(run, sentinel) && !hiddenByWood(run, sentinel)) {
				enter(sentinel, 'walk')
				return
			}
			turn(sentinel, towards, dt * 3.4)
			sentinel.aim.lerp(chest(run), 1 - Math.exp(-dt * 6.5))
		}
		if (sentinel.timer < duration) return
		sentinel.rounds = 0
		enter(sentinel, 'burst')
	}
	const next = sentinel.rounds * 0.125
	const oneHanded = disarmed(sentinel, 'left') || disarmed(sentinel, 'right')
	if (sentinel.rounds < (oneHanded ? 1 : 3) && sentinel.timer >= next) {
		const { from, end, hit, box, piece, direction } = trace(
			run,
			sentinel,
			oneHanded ? 0 : (sentinel.rounds - 1) * 0.012,
		)
		if (piece) run.debris.strikePiece(piece, { point: end, direction }, 1)
		if (box) damageBox(run, box, { point: end, direction }, 3)
		sentinel.rounds++
		if (hit) hurt(run, round, 'sentinel')
		emit(run, { type: 'shot', robot: sentinel, from, end, hit })
	}
	if (sentinel.timer > 0.62) enter(sentinel, 'walk')
}

/** Laser progress from 0 to 1, or undefined when the rifle is idle. */
export function laser(run: Run, sentinel: Sentinel) {
	if (sentinel.state === 'burst') return 1
	if (sentinel.state !== 'aim') return
	const rate = PACING[run.difficulty].rate * (sentinel.pace ?? 1)
	return Math.min(1, (sentinel.timer * rate) / AIM_TIME)
}

export function advanceRobots(run: Run, dt: number) {
	for (const robot of robots(run)) {
		robot.velocity.copy(robot.position)
		if (robot.wait) robot.wait = Math.max(0, robot.wait - dt)
		if (robot.kind === 'hound') advanceHound(run, robot, dt)
		else advanceSentinel(run, robot, dt)
		robot.velocity.subVectors(robot.position, robot.velocity).divideScalar(dt)
	}
}

// Local X (the model faces +Z), height, forward, radius, damage, part.
type Shape = [number, number, number, number, number, Zone]
const SHAPES: Record<Robot['kind'], Shape[]> = {
	sentinel: [
		[0, 1.74, 0.02, 0.17, 2.6, 'head'],
		[0, 1.36, 0, 0.255, 1, 'chest'],
		[0, 1.08, 0, 0.18, 1, 'chest'],
		[0, 0.92, 0, 0.21, 1, 'chest'],
	],
	hound: [
		[0, 0.55, 0.27, 0.22, 1, 'chest'],
		[0, 0.55, -0.05, 0.22, 1, 'chest'],
		[0, 0.53, -0.32, 0.21, 1, 'chest'],
		[0, 0.66, 0.58, 0.18, 1.6, 'head'],
	],
}
for (const side of [-1, 1]) {
	const hand = side > 0 ? 'leftHand' : 'rightHand'
	const arm = side > 0 ? 'leftArm' : 'rightArm'
	const leg = side > 0 ? 'leftLeg' : 'rightLeg'
	const rear = side > 0 ? 'leftRear' : 'rightRear'
	SHAPES.sentinel.push(
		[
			side * 0.14,
			side > 0 ? 1.01 : 1.13,
			side > 0 ? 0.385 : 0.2,
			0.075,
			0.8,
			hand,
		],
		[side * 0.29, 1.44, 0, 0.115, 0.8, arm],
		[side * 0.29, 1.26, 0.06, 0.112, 0.8, arm],
	)
	for (const y of [0.14, 0.33, 0.52, 0.71])
		SHAPES.sentinel.push([side * 0.15, y, 0.03, 0.13, 0.7, leg])
	for (const y of [0.12, 0.29])
		SHAPES.hound.push(
			[side * 0.19, y, 0.3, 0.11, 0.6, leg],
			[side * 0.19, y, -0.3, 0.11, 0.6, rear],
		)
}
const sphere = new Sphere()
const contact = new Vector3()

function disarmed(robot: Pick<Sentinel, 'broken'>, side: 'left' | 'right') {
	return robot.broken.has(`${side}Arm`) || robot.broken.has(`${side}Hand`)
}

function missing(robot: Robot, zone: Zone) {
	if (zone === 'head' || zone === 'chest') return false
	if (robot.kind === 'hound') return robot.broken.has(zone)
	if (zone === 'leftHand') return disarmed(robot, 'left')
	if (zone === 'rightHand') return disarmed(robot, 'right')
	return (zone === 'leftArm' || zone === 'rightArm') && robot.broken.has(zone)
}

/** Every part of a robot that can be hit, in world space. The model supplies
 * the live pose. Headless runs use the standing pose.
 */
export function volumes(robot: Robot) {
	if (robot.kind === 'sentinel' && robot.targets)
		return robot.targets.filter(({ zone }) => !missing(robot, zone))
	const scale = robot.kind === 'hound' ? HOUND_SCALE : SENTINEL_SCALE
	const sin = Math.sin(robot.yaw) * scale
	const cos = Math.cos(robot.yaw) * scale
	return SHAPES[robot.kind]
		.filter(([, , , , , zone]) => !missing(robot, zone))
		.map(([x, y, z, radius, damage, zone]) => ({
			center: new Vector3(
				robot.position.x + sin * z + cos * x,
				robot.position.y + y * scale,
				robot.position.z + cos * z - sin * x,
			),
			radius: radius * scale,
			damage,
			zone,
		}))
}

export function strike(
	robot: Robot,
	ray: Ray,
): { distance: number; damage: number; zone: Zone } {
	let distance = Infinity
	let damage = 0
	let zone: Zone = 'chest'
	for (const target of volumes(robot)) {
		sphere.center.copy(target.center)
		sphere.radius = target.radius
		if (!ray.intersectSphere(sphere, contact)) continue
		const range = contact.distanceTo(ray.origin)
		if (range >= distance) continue
		distance = range
		damage = target.damage
		zone = target.zone
	}
	return { distance, damage, zone }
}

/** Apply one shell's combined damage. Returns true when it destroys the robot. */
export function damageRobot(
	run: Run,
	robot: Robot,
	amount: number,
	impact?: Impact & { zone: Zone },
	focusedDamage = amount,
) {
	robot.impact = impact
	robot.health -= amount
	if (impact && focusedDamage >= 1.2) {
		const { zone } = impact
		const repeated = robot.broken.has(zone)
		robot.broken.add(zone)
		if (robot.kind === 'sentinel') {
			// A light hit strips the guard. Concentrated fire or a second hit
			// takes out the load-bearing joint and the machine collapses.
			const leg = zone === 'leftLeg' || zone === 'rightLeg'
			const lostLeg = leg && (focusedDamage >= 7.5 || repeated)
			const lostHead = zone === 'head' && (focusedDamage >= 5 || repeated)
			if (
				lostLeg ||
				lostHead ||
				(disarmed(robot, 'left') && disarmed(robot, 'right'))
			)
				robot.health = 0
		}
	}
	if (robot.health > 0) {
		// A solid hit breaks the aim, so returning fire is a defence.
		if (
			robot.kind === 'sentinel' &&
			amount >= 6 &&
			robot.state !== 'drop' &&
			robot.state !== 'land'
		)
			enter(robot, 'stagger')
		return false
	}
	run.hounds = run.hounds.filter((other) => other !== robot)
	run.sentinels = run.sentinels.filter((other) => other !== robot)
	enter(robot, 'dead')
	run.wrecks.push(robot)
	const same = run.wrecks.filter((wreck) => wreck.kind === robot.kind)
	if (same.length > 2) run.wrecks.splice(run.wrecks.indexOf(same[0]), 1)
	if (robot.kind === 'sentinel') {
		// Keep the pickup clear of the falling machine.
		const position = robot.position.clone().setY(0)
		slide(
			run.obstacles,
			position,
			Math.cos(robot.yaw) * 0.75,
			-Math.sin(robot.yaw) * 0.75,
		)
		run.drops.push({ position, shells: 4 })
	}
	emit(run, { type: 'down', robot })
	return true
}
