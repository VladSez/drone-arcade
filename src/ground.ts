import { MathUtils, Ray, Sphere, Vector3 } from 'three'
import {
	LANDINGS,
	distanceToCover,
	heading,
	openGround,
	slide,
} from './arena.ts'
import type { Run } from './simulation.ts'

const DROP_HEIGHT = 7.4
export const MUZZLE_HEIGHT = 1.42
const LOCK_TIME = 0.27
export const AIM_TIME = 1.15
export const HOUND_HEALTH = 4
export const SENTINEL_HEALTH = 28
const WRECK_TIME = 14
const HOUND_SPEED = 5.3
const LEAP_TIME = 0.5
/** Feet this high clear a leaping hound's jaws. */
const BITE_HEIGHT = 0.45

const PACING = {
	Rookie: { rate: 0.82, bite: 12, round: 6 },
	Normal: { rate: 1, bite: 20, round: 11 },
	Veteran: { rate: 1.16, bite: 30, round: 16 },
} as const

type Body = {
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
}
export type Robot = Hound | Sentinel
export type RobotEvent = {
	type: 'land' | 'step' | 'crouch' | 'leap' | 'bite' | 'aim' | 'shot' | 'down'
	robot: Robot
	/** Where a round stopped, and whether it stopped in the player. */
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

function walk(
	run: Run,
	robot: Robot,
	speed: number,
	dt: number,
	x: number,
	z: number,
) {
	const before = robot.position.clone()
	robot.speed = MathUtils.damp(robot.speed, speed, 7, dt)
	slide(robot.position, x * robot.speed * dt, z * robot.speed * dt)
	for (const other of robots(run)) {
		if (other === robot) continue
		const gap = offset
			.subVectors(robot.position, other.position)
			.setY(0)
			.length()
		if (gap < 0.9 && gap > 0.001)
			slide(
				robot.position,
				(offset.x / gap) * (0.9 - gap) * 4 * dt,
				(offset.z / gap) * (0.9 - gap) * 4 * dt,
			)
	}
	const stride = robot.kind === 'hound' ? 0.55 : 0.74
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

function advanceHound(run: Run, hound: Hound, dt: number) {
	const { rate, bite } = PACING[run.difficulty]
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
			hound.position,
			Math.sin(hound.yaw) * hound.speed * dt,
			Math.cos(hound.yaw) * hound.speed * dt,
		)
		if (hound.timer > 0.85 / rate) enter(hound, 'chase')
		return
	}
	if (hound.state === 'chase') {
		const open = openGround(hound.position, run.player)
		if (open) step.copy(towards).normalize()
		else heading(hound.position, run.player, step)
		if (open && distance > 4) {
			// Approach on a curve so a pair cannot be hit with one lazy shot.
			const drift = hound.flank * Math.min(0.75, (distance - 4) * 0.11)
			const flank = offset
				.set(step.x + step.z * drift, 0, step.z - step.x * drift)
				.normalize()
			// Look a metre ahead so flanking cannot send us back behind a corner.
			const ahead = hound.position.clone().add(flank)
			if (openGround(hound.position, ahead) && openGround(ahead, run.player))
				step.copy(flank)
		}
		turn(hound, step, dt * 9)
		// Nobody outruns a hound: it gallops just faster than its target flees.
		const flight = escaping(run, towards, open)
		const speed = Math.max(HOUND_SPEED * rate, flight + 2.2 * rate)
		walk(run, hound, speed, dt, step.x, step.z)
		// Only one hound commits at a time.
		const busy = run.hounds.some(
			(other) => other.state === 'crouch' || other.state === 'leap',
		)
		if (open && distance < 3.7 - flight * 0.17 && !busy) {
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
			.multiplyScalar(9.2 + flight * 0.5)
		hound.yaw = Math.atan2(hound.leap.x, hound.leap.z)
		hound.bitten = false
		enter(hound, 'leap')
		emit(run, { type: 'leap', robot: hound })
		return
	}
	const t = Math.min(1, hound.timer / LEAP_TIME)
	slide(hound.position, hound.leap.x * dt, hound.leap.z * dt)
	hound.position.y = 4 * 0.62 * t * (1 - t)
	if (!hound.bitten && distance < 0.78 && run.lift < BITE_HEIGHT) {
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

/** Match the rifle position in the model, held to the right of the spine. */
export function muzzle(sentinel: Sentinel) {
	const { position, yaw } = sentinel
	const forward = 0.62
	const right = 0.11
	return new Vector3(
		position.x + Math.sin(yaw) * forward - Math.cos(yaw) * right,
		position.y + MUZZLE_HEIGHT,
		position.z + Math.cos(yaw) * forward + Math.sin(yaw) * right,
	)
}

function chest(run: Run) {
	return run.player.clone().setY(run.player.y - 0.38)
}

function clearShot(run: Run, sentinel: Sentinel) {
	const origin = muzzle(sentinel)
	const direction = chest(run).sub(origin)
	const distance = direction.length()
	return distanceToCover(new Ray(origin, direction.normalize())) > distance
}

/** Stop the laser and each round at the player, a crate or the wall. */
export function trace(run: Run, sentinel: Sentinel, sweep = 0) {
	const origin = muzzle(sentinel)
	const direction = sentinel.aim.clone().sub(origin).normalize()
	direction
		.add(new Vector3(-direction.z, 0, direction.x).multiplyScalar(sweep))
		.normalize()
	const ray = new Ray(origin, direction)
	const reach = distanceToCover(ray)
	const feet = run.player.clone().setY(0.25 + run.lift)
	const head = run.player.clone().setY(1.72 + run.lift)
	const point = new Vector3()
	const miss = ray.distanceSqToSegment(feet, head, point)
	const distance = point.distanceTo(origin)
	const hit = miss < 0.34 ** 2 && distance < reach
	return { end: ray.at(hit ? distance : reach, new Vector3()), hit }
}

function advanceSentinel(run: Run, sentinel: Sentinel, dt: number) {
	const { rate, round } = PACING[run.difficulty]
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
		heading(sentinel.position, run.player, step)
		const clear = clearShot(run, sentinel)
		// Hold a useful firing distance, and give ground when crowded.
		const pace = !clear || distance > 6 ? 1.75 : distance < 3 ? -0.9 : 0
		const facing = turn(sentinel, clear ? towards : step, dt * 3.4 * rate)
		if (facing < 1) walk(run, sentinel, pace * rate, dt, step.x, step.z)
		if (
			clear &&
			facing < 0.12 &&
			distance < 15 &&
			sentinel.timer > 1.25 / rate
		) {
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
			if (!clearShot(run, sentinel)) {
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
	if (sentinel.rounds < 3 && sentinel.timer >= next) {
		const { end, hit } = trace(run, sentinel, (sentinel.rounds - 1) * 0.012)
		sentinel.rounds++
		if (hit) hurt(run, round, 'sentinel')
		emit(run, { type: 'shot', robot: sentinel, end, hit })
	}
	if (sentinel.timer > 0.62) enter(sentinel, 'walk')
}

/** Laser progress from 0 to 1, or undefined when the rifle is idle. */
export function laser(run: Run, sentinel: Sentinel) {
	if (sentinel.state === 'burst') return 1
	if (sentinel.state !== 'aim') return
	return Math.min(1, (sentinel.timer * PACING[run.difficulty].rate) / AIM_TIME)
}

export function advanceRobots(run: Run, dt: number) {
	for (const hound of run.hounds) advanceHound(run, hound, dt)
	for (const sentinel of run.sentinels) advanceSentinel(run, sentinel, dt)
	for (const wreck of run.wrecks) {
		wreck.timer += dt
		wreck.fall += 9.81 * dt
		wreck.position.y = Math.max(0, wreck.position.y - wreck.fall * dt)
	}
	run.wrecks = run.wrecks.filter((wreck) => wreck.timer < WRECK_TIME)
}

const SHAPES: Record<
	Robot['kind'],
	[number, number, number, number, number][]
> = {
	// right, up, forward, radius, damage
	sentinel: [
		[0, 1.74, 0.02, 0.17, 2.6],
		[0, 1.36, 0, 0.27, 1],
		[0, 1.08, 0, 0.18, 1],
		[0, 0.92, 0, 0.21, 1],
		[-0.13, 0.52, 0.03, 0.15, 0.7],
		[0.13, 0.52, 0.03, 0.15, 0.7],
	],
	hound: [
		[0, 0.55, 0.27, 0.24, 1],
		[0, 0.55, -0.05, 0.24, 1],
		[0, 0.53, -0.32, 0.22, 1],
		[0, 0.66, 0.58, 0.18, 1.6],
		[0, 0.24, 0.28, 0.16, 0.6],
		[0, 0.24, -0.3, 0.16, 0.6],
	],
}
const sphere = new Sphere()
const contact = new Vector3()

/** Find the closest part of a robot along a pellet's path. */
export function strike(robot: Robot, ray: Ray) {
	let distance = Infinity
	let damage = 0
	const sin = Math.sin(robot.yaw)
	const cos = Math.cos(robot.yaw)
	for (const [x, y, z, radius, value] of SHAPES[robot.kind]) {
		sphere.center.set(
			robot.position.x + sin * z - cos * x,
			robot.position.y + y,
			robot.position.z + cos * z + sin * x,
		)
		sphere.radius = radius
		if (!ray.intersectSphere(sphere, contact)) continue
		const range = contact.distanceTo(ray.origin)
		if (range >= distance) continue
		distance = range
		damage = value
	}
	return { distance, damage }
}

/** Apply one shell's combined damage. Returns true when it destroys the robot. */
export function damageRobot(run: Run, robot: Robot, amount: number) {
	robot.health -= amount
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
	robot.fall = 0
	run.wrecks.push(robot)
	const same = run.wrecks.filter((wreck) => wreck.kind === robot.kind)
	if (same.length > 2) run.wrecks.splice(run.wrecks.indexOf(same[0]), 1)
	if (robot.kind === 'sentinel') {
		// It topples backwards, so throw the shells clear to one side.
		const position = robot.position.clone().setY(0)
		slide(position, Math.cos(robot.yaw) * 0.75, -Math.sin(robot.yaw) * 0.75)
		run.drops.push({ position, shells: 4 })
	}
	emit(run, { type: 'down', robot })
	return true
}
