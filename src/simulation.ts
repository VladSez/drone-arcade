import { type Box3, MathUtils, Ray, Vector3 } from 'three'
import { makeDebris, type Piece } from './debris.ts'
import {
	FLOOR_SOLIDS,
	SWITCHES,
	SECTION_STRENGTH,
	blastBoxes,
	coverHit,
	damageBox,
	intactBoxes,
} from './arena.ts'
import {
	advanceRobots,
	damageRobot,
	drop,
	shotHit,
	type Enemy,
	type Hound,
	type Zone,
	type Impact,
	hurt,
	type Robot,
	type RobotEvent,
	type Sentinel,
} from './ground.ts'

/** How a gun shoots and handles. Each run carries one. */
export type Weapon = {
	pellets: number
	/** Radius of the pattern at one metre, from the hip and aimed. */
	spread: number
	aimSpread: number
	/** Multiplies what each pellet does to robots and crates. */
	damage: number
	/** Seconds between shots. */
	cooldown: number
	capacity: number
	/** Seconds to load one round. */
	loadTime: number
	/** How far the gun and the view kick, where 1 is the shotgun. */
	recoil: number
}
export const SHOTGUN: Weapon = {
	pellets: 16,
	spread: 0.085,
	aimSpread: 0.048,
	damage: 1,
	cooldown: 0.78,
	capacity: 5,
	loadTime: 0.62,
	recoil: 1,
}
export const LOAD_TIME = SHOTGUN.loadTime
export const GATE_TIME = 22
export const MAX_DRONES = 3
export const SPRINT_SPEED = 6.35
const EYE_HEIGHT = 1.66
const JUMP_SPEED = 4.3
/** A little stronger than real gravity, so a jump feels quick. Peaks at 0.77 m. */
const GRAVITY = 12
/** Time to regain footing, so that hopping nonstop is no way to avoid bites. */
const FOOTING_TIME = 0.18
type Wave = { drones?: number; hounds?: number; sentinels?: number }
const OPENING: Wave[] = [{ drones: 1 }, { drones: 2 }, { hounds: 2 }]
/** Each restored switch brings a stronger rotation. */
const ROTATIONS: Wave[][] = [
	[{ drones: 2 }, { drones: 1, hounds: 1 }, { hounds: 2 }],
	[{ sentinels: 1 }, { drones: 1, hounds: 1 }, { sentinels: 1, drones: 1 }],
	[
		{ sentinels: 1, hounds: 1 },
		{ drones: 2, hounds: 1 },
		{ sentinels: 1, drones: 1, hounds: 1 },
	],
]
const BREAK_TIME = 1.65
/** Only heavy wreckage stops a dive. Chips, plates and boards bounce off. */
const DIVE_STOPPING_MASS = 2
const MAX_BODY_DAMAGE = 13
// Several pellets through the same leg can shear it off without destroying the chassis.
const MAX_HOUND_LEG_DAMAGE = 2.4
export { SWITCHES }
// Keep the cases and their markers clear of the inner rails at x = ±6.21.
export const CACHE = [new Vector3(-5.64, 1, 9.5), new Vector3(5.64, 1, -4.5)]
// A few steps off the way to each power box, and clear of the outer rails.
export const MEDKITS = [new Vector3(-9.4, 0, -12.6), new Vector3(9.6, 0, -5.6)]
export const MEDKIT_HEALTH = 35
export const EXIT = new Vector3(0, 1.65, -17.5)
export const DIFFICULTIES = ['Normal', 'Veteran', 'Rookie'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]
const PACING = {
	Rookie: { interval: 8.3, gap: 1.45, rate: 0.8, damage: 20 },
	Normal: { interval: 6.85, gap: 1.2, rate: 1, damage: 34 },
	Veteran: { interval: 5.85, gap: 1, rate: 1.18, damage: 50 },
} as const

export function startRun(difficulty: Difficulty, weapon = SHOTGUN) {
	const player = new Vector3(0, EYE_HEIGHT, 13)
	return {
		difficulty,
		weapon,
		health: 100,
		killer: undefined as Enemy | undefined,
		time: 0,
		enemiesPausedUntil: 0,
		kills: 0,
		downed: { drone: 0, hound: 0, sentinel: 0 },
		shots: 0,
		/** Shells with at least one pellet on an enemy. */
		hits: 0,
		shells: weapon.capacity,
		reserve: difficulty === 'Rookie' ? 13 : 7,
		reload: 0,
		reloadQueued: false,
		cooldown: 0,
		player,
		lastPosition: player.clone(),
		/** Horizontal only. Enemies lead their attacks with it. */
		velocity: new Vector3(),
		/** Height of the feet above the floor, and how fast they are rising. */
		lift: 0,
		rise: 0,
		airborne: false,
		footing: 0,
		drones: [] as Drone[],
		hounds: [] as Hound[],
		sentinels: [] as Sentinel[],
		// Render the severed parts once, from the last animated pose.
		debris: makeDebris(),
		wrecks: [] as Robot[],
		obstacles: FLOOR_SOLIDS,
		boxes: intactBoxes(),
		smashed: new Map<Box3, Impact>(),
		events: [] as RobotEvent[],
		drops: [] as { position: Vector3; shells: number }[],
		stage: 0,
		stageWave: 0,
		metHounds: false,
		wave: 0,
		waveSize: 0,
		waveKills: 0,
		spawnIn: 0,
		won: false,
		powered: SWITCHES.map(() => false),
		collected: CACHE.map(() => false),
		healed: MEDKITS.map(() => false),
		gateTime: GATE_TIME,
		hold: 0,
		holdIndex: -1,
	}
}
export type Run = ReturnType<typeof startRun>
export type Drone = {
	position: Vector3
	phase: number
	flank: number
	size: number
	attackIn: number
	cue?: 'warning' | 'launch'
	dive?: Vector3
	/** Multiply its speed and the damage it does. Both default to 1. */
	pace?: number
	power?: number
}

/** Leave the ground. Returns false in the air or just after landing. */
export function jump(run: Run) {
	if (!run.health || run.airborne || run.footing > 0) return false
	run.airborne = true
	run.rise = JUMP_SPEED
	return true
}

/** Carry a jump through the air. Runs on after death, so the body still falls. */
export function advanceJump(run: Run, dt: number) {
	run.footing = Math.max(0, run.footing - dt)
	if (!run.airborne) return
	run.lift += run.rise * dt - (GRAVITY * dt * dt) / 2
	run.rise -= GRAVITY * dt
	if (run.lift <= 0) {
		run.lift = run.rise = 0
		run.airborne = false
		run.footing = FOOTING_TIME
	}
	run.player.y = EYE_HEIGHT + run.lift
}

export function movePlayer(run: Run, delta: Vector3) {
	for (const axis of ['x', 'z'] as const) {
		const previous = run.player[axis]
		const limit = axis === 'x' ? 11.45 : 17.45
		run.player[axis] = MathUtils.clamp(previous + delta[axis], -limit, limit)
		for (const box of run.obstacles) {
			if (
				box.distanceToPoint(new Vector3(run.player.x, 1, run.player.z)) < 0.37
			)
				run.player[axis] = previous
		}
		for (const { position } of run.sentinels) {
			const gap = Math.hypot(
				run.player.x - position.x,
				run.player.z - position.z,
			)
			const before =
				axis === 'x'
					? Math.hypot(previous - position.x, run.player.z - position.z)
					: Math.hypot(run.player.x - position.x, previous - position.z)
			if (position.y < 1.9 && gap < 0.62 && gap < before)
				run.player[axis] = previous
		}
	}
}

export function enemiesLeft(run: Run) {
	return run.drones.length + run.hounds.length + run.sentinels.length
}

function nextWave(run: Run) {
	const stage = run.powered.filter(Boolean).length
	if (stage !== run.stage) {
		run.stage = stage
		run.stageWave = 0
	}
	// Drones and then hounds always come first, even if a switch is restored
	// early. Restoring one only skips the second pair of drones.
	if (!stage && run.wave < OPENING.length) return OPENING[run.wave]
	if (!run.metHounds) return OPENING[run.wave ? 2 : 0]
	const rotation = ROTATIONS[stage]
	return rotation[run.stageWave++ % rotation.length]
}

function spawnWave(run: Run) {
	const { drones = 0, hounds = 0, sentinels = 0 } = nextWave(run)
	run.waveSize = drones + hounds + sentinels
	if (hounds) run.metHounds = true
	run.wave++
	run.waveKills = 0
	for (let i = 0; i < sentinels; i++) drop(run, 'sentinel', i)
	for (let i = 0; i < hounds; i++) drop(run, 'hound', i)

	const side = run.wave % 2 === 0 ? 1 : -1
	const z = run.player.z < -4 ? 15 : -16
	const { interval, gap } = PACING[run.difficulty]
	const lanes = drones === 1 ? [0] : [side, -side, 0]
	const firstDive = run.wave === 1 ? 6 : 3.85
	// Send the two outside drones from opposite sides, then the center drone.
	for (let i = 0; i < drones; i++) {
		const flank = lanes[i]
		run.drones.push({
			position: new Vector3(flank * (z < 0 ? 7 : -7), 3.8 + i, z),
			size: 0.49,
			flank,
			phase: run.wave * 1.1 + i * 2.7,
			attackIn: firstDive + i * gap,
		})
	}

	// Clearing a wave early buys a window for reloading or working a switch.
	run.spawnIn = interval - (run.powered.every(Boolean) ? 0.65 : 0)
}

/** Spare shells for destroying every enemy in a group. */
export function earnedWaveBonus(run: Run) {
	return run.waveKills === run.waveSize ? Math.max(0, run.waveSize - 1) : 0
}

function finishWave(run: Run) {
	run.spawnIn = Math.max(run.spawnIn, BREAK_TIME)
	run.reserve += earnedWaveBonus(run)
}

/** One more drone hit would end the run. */
/** The unused medkit within reach, or -1. */
export function nearMedkit(run: Run) {
	const { x, z } = run.player
	return MEDKITS.findIndex(
		(kit, i) => !run.healed[i] && Math.hypot(x - kit.x, z - kit.z) < 1.5,
	)
}

export function lowHealth(run: Run) {
	return run.health <= PACING[run.difficulty].damage
}

/** Three shells or fewer, loaded and spare. */
export function lowAmmo(run: Run) {
	return run.shells + run.reserve <= 3
}

/** The pump action must finish before the next shell can be inserted. */
export function reload(run: Run) {
	if (run.reload > 0 || run.shells >= run.weapon.capacity || !run.reserve)
		return false
	if (run.cooldown > 0) {
		run.reloadQueued = true
		return false
	}
	run.reloadQueued = false
	run.reload = run.weapon.loadTime
	return true
}

export function fire(run: Run, direction: Vector3, aiming: boolean) {
	if (run.cooldown > 0 || !run.shells) return
	const { weapon } = run
	run.reload = 0
	run.shots++
	run.cooldown = weapon.cooldown
	run.shells--
	const impacts = []
	const wounds = new Map<
		Robot,
		{
			body: number
			weak: number
			legs: number
			focused: number
			zone: Zone
			point: Vector3
		}
	>()
	const downed = new Set<Drone>()
	const debrisHits = new Map<Piece, Impact & { pellets: number }>()
	const boxHits = new Map<Box3, Impact & { damage: number }>()
	const right = new Vector3(-direction.z, 0, direction.x).normalize()
	const up = right.clone().cross(direction)
	for (let i = 0; i < weapon.pellets; i++) {
		// Stratify the pattern so a well centred shot always connects.
		const angle = 2.4 * i + run.shots
		const spread =
			Math.sqrt(i / Math.max(1, weapon.pellets - 1)) *
			(aiming ? weapon.aimSpread : weapon.spread)
		const aim = direction
			.clone()
			.addScaledVector(right, Math.cos(angle) * spread)
			.addScaledVector(up, Math.sin(angle) * spread)
		const ray = new Ray(run.player, aim.normalize())
		const {
			distance,
			box,
			piece,
			robot,
			damage: contact,
			zone,
			drone: hit,
		} = shotHit(run, ray)
		const damage = contact * weapon.damage
		const position = ray.at(distance, new Vector3())
		if (piece) {
			const impact = debrisHits.get(piece) ?? {
				point: position,
				direction: aim,
				pellets: 0,
			}
			impact.pellets++
			debrisHits.set(piece, impact)
		}
		if (robot) {
			// Pellets are ordered from the reticle out. The innermost contact
			// decides what tears off, while all pellets contribute damage.
			const wound = wounds.get(robot) ?? {
				body: 0,
				weak: 0,
				legs: 0,
				focused: 0,
				zone,
				point: position,
			}
			if (zone === wound.zone) wound.focused += damage
			if (zone === 'head') wound.weak += damage
			else if (robot.kind === 'hound' && zone !== 'chest') wound.legs += damage
			else wound.body += damage
			wounds.set(robot, wound)
		}
		if (hit) downed.add(hit)
		if (box) {
			const impact = boxHits.get(box) ?? {
				point: position,
				direction: aim,
				damage: 0,
			}
			// Give the centre pellet the deciding vote on an even split at the seam.
			impact.damage += (i === 0 ? 2 : 1) * weapon.damage
			boxHits.set(box, impact)
		}
		impacts.push({ position, hit: Boolean(hit), robot, box, piece })
	}
	for (const [piece, impact] of debrisHits)
		run.debris.strikePiece(piece, impact, impact.pellets)
	for (const [box, impact] of boxHits)
		damageBox(run, box, impact, impact.damage)
	for (const drone of downed) {
		blastBoxes(run, drone.position)
		run.kills++
		run.downed.drone++
		run.waveKills++
		run.drones.splice(run.drones.indexOf(drone), 1)
		if (!enemiesLeft(run)) finishWave(run)
	}
	for (const [robot, { body, weak, legs, focused, zone, point }] of wounds) {
		// Plating caps chassis damage. Joint damage uses the full pellet count.
		const damage =
			Math.min(body, MAX_BODY_DAMAGE) +
			weak +
			Math.min(legs, MAX_HOUND_LEG_DAMAGE)
		const destroyed = damageRobot(
			run,
			robot,
			damage,
			{
				zone,
				point,
				direction: point.clone().sub(run.player).normalize(),
			},
			focused,
		)
		if (!destroyed) continue
		run.kills++
		run.downed[robot.kind]++
		run.waveKills++
		if (!enemiesLeft(run)) finishWave(run)
	}
	if (impacts.some(({ hit, robot }) => hit || robot)) run.hits++
	return impacts
}

function advanceDrone(run: Run, drone: Drone, dt: number) {
	const { position, phase } = drone
	const towards = run.player.clone().sub(position)
	const distance = towards.length()
	if (!drone.dive) {
		const rate = PACING[run.difficulty].rate * (drone.pace ?? 1)
		drone.attackIn -= dt * rate
		if (drone.attackIn > 0) {
			towards.y = 0
			towards.normalize()
			const forward = MathUtils.clamp((distance - 6) * 1.6, -4, 8.5)
			const weave = Math.sin(run.time * 2 + phase)
			const side = drone.attackIn < 1 ? 0 : weave * 3.85 + drone.flank * 1.4
			position.x = MathUtils.clamp(
				position.x + dt * (forward * towards.x + side * towards.z),
				-10.6,
				10.6,
			)
			position.z = MathUtils.clamp(
				position.z + dt * (forward * towards.z - side * towards.x),
				-16.5,
				16.5,
			)
			position.y = MathUtils.damp(
				position.y,
				3.65 + drone.flank * 0.35 + 0.47 * Math.sin(run.time * 2.1 + phase),
				3,
				dt,
			)
			return true
		}
		// Lead steady movement once. After launch there is no steering, so
		// changing direction at the last instant can still beat the dive.
		const speed = 13 * rate
		const lead = towards.clone()
		for (let i = 0; i < 4; i++) {
			const travelTime = lead.length() / speed
			lead.copy(towards).addScaledVector(run.velocity, travelTime)
		}
		drone.dive = lead.normalize().multiplyScalar(speed)
	}
	const travel = drone.dive.length() * dt
	const ray = new Ray(position, drone.dive.clone().normalize())
	const { distance: reach, box, piece } = coverHit(ray, run, DIVE_STOPPING_MASS)
	if (reach <= travel) {
		ray.at(reach, position)
		if (piece)
			run.debris.strikePiece(
				piece,
				{ point: position, direction: ray.direction },
				6,
			)
		if (box)
			damageBox(
				run,
				box,
				{ point: position.clone(), direction: ray.direction },
				SECTION_STRENGTH,
			)
		return false
	}
	position.addScaledVector(drone.dive, dt)
	if (position.distanceTo(run.player) > 0.88) return true
	hurt(run, PACING[run.difficulty].damage * (drone.power ?? 1), 'drone')
	return false
}

export function update(run: Run, dt: number, interacting = false) {
	if (dt <= 0 || run.won || run.health === 0) return
	run.time += dt
	advanceJump(run, dt)
	run.velocity
		.subVectors(run.player, run.lastPosition)
		.setY(0)
		.divideScalar(dt)
		.clampLength(0, SPRINT_SPEED)
	run.lastPosition.copy(run.player)
	run.cooldown = Math.max(0, run.cooldown - dt)
	if (run.reloadQueued && run.cooldown === 0) reload(run)
	if (run.reload > 0) {
		run.reload = Math.max(0, run.reload - dt)
		if (!run.reload) {
			run.shells++
			run.reserve--
			reload(run)
		}
	}
	run.spawnIn = Math.max(0, run.spawnIn - dt)
	if (!enemiesLeft(run) && !run.spawnIn) spawnWave(run)
	// After a tutorial the player can act before enemies resume their attacks.
	const enemyDt = Math.min(dt, run.time - run.enemiesPausedUntil)
	if (enemyDt > 0) {
		if (run.drones.length) {
			run.drones = run.drones.filter((drone) =>
				advanceDrone(run, drone, enemyDt),
			)
			if (!enemiesLeft(run)) finishWave(run)
		}
		advanceRobots(run, enemyDt)
	}
	if (!run.health) return
	for (const [i, position] of CACHE.entries()) {
		if (!run.collected[i] && run.player.distanceTo(position) < 1.9) {
			run.collected[i] = true
			run.reserve += 4
		}
	}
	// At full health a medkit stays where it is, ready for later.
	const kit = run.health < 100 ? nearMedkit(run) : -1
	if (kit >= 0) {
		run.healed[kit] = true
		run.health = Math.min(100, run.health + MEDKIT_HEALTH)
	}
	run.drops = run.drops.filter(({ position, shells }) => {
		const { x, z } = run.player
		if (Math.hypot(x - position.x, z - position.z) > 1.35) return true
		run.reserve += shells
		return false
	})
	const index = SWITCHES.findIndex(
		(position, i) => !run.powered[i] && run.player.distanceTo(position) < 2.35,
	)
	if (index !== run.holdIndex || !interacting) run.hold = 0
	run.holdIndex = index
	if (index >= 0 && interacting) {
		run.hold += dt / 1.35
		if (run.hold >= 1) {
			run.powered[index] = true
			run.hold = 0
			run.holdIndex = -1
			run.spawnIn = Math.min(run.spawnIn, BREAK_TIME)
		}
	}
	if (run.powered.every(Boolean)) {
		run.gateTime = Math.max(0, run.gateTime - dt)
		run.won = run.gateTime === 0 && run.player.distanceTo(EXIT) < 2
	}
}
