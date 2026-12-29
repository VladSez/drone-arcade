import { MathUtils, Ray, Vector3 } from 'three'
import { OBSTACLES, distanceToCover } from './arena.ts'
import {
	advanceRobots,
	damageRobot,
	drop,
	robots,
	strike,
	type Enemy,
	type Hound,
	hurt,
	type Robot,
	type RobotEvent,
	type Sentinel,
} from './ground.ts'

// Rifles trade stopping power for range and rate of fire. Even held down, they
// deal less damage per second than the shotgun does up close.
export const WEAPONS = {
	shotgun: {
		name: 'Pump 12',
		capacity: 5,
		loadTime: 0.62,
		rackTime: 0,
		interval: 0.78,
		damage: 1,
		kick: 14,
	},
	m4: {
		name: 'M4',
		capacity: 30,
		loadTime: 2.1,
		rackTime: 0.45,
		interval: 0.085,
		damage: 1,
		kick: 2,
		climb: 3.5,
		spread: { aimed: 0.003, hip: 0.014, sustained: 0.028 },
	},
	ak47: {
		name: 'AK-47',
		capacity: 30,
		loadTime: 2.4,
		rackTime: 0.65,
		interval: 0.12,
		damage: 1.4,
		kick: 4,
		climb: 5.5,
		spread: { aimed: 0.004, hip: 0.018, sustained: 0.038 },
	},
} as const
export type Weapon = keyof typeof WEAPONS
/** Each restored switch unlocks a rifle. The first stage is shotgun only. */
export const RIFLES = [
	{ weapon: 'm4', switches: 1, position: new Vector3(4, 1.47, 6) },
	{ weapon: 'ak47', switches: 2, position: new Vector3(-3, 1.57, -2) },
] as const
/** One pellet brings a drone down. Rifle rounds need three or four hits. */
const DRONE_HEALTH = 4
/** Share of the sustained spread added by each rifle round. */
const BLOOM_PER_ROUND = 0.12
export const GATE_TIME = 22
export const MAX_DRONES = 3
export const SPRINT_SPEED = 6.35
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
const MAX_BODY_DAMAGE = 13
export const SWITCHES = [
	new Vector3(-11.4, 1.45, -8),
	new Vector3(11.4, 1.45, 0),
]
// Keep the cases and their markers clear of the inner rails at x = ±6.21.
export const CACHE = [new Vector3(-5.64, 1, 9.5), new Vector3(5.64, 1, -4.5)]
export const EXIT = new Vector3(0, 1.65, -17.5)
export const DIFFICULTIES = ['Normal', 'Veteran', 'Rookie'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]
const PACING = {
	Rookie: { interval: 8.3, gap: 1.45, rate: 0.8, damage: 20 },
	Normal: { interval: 6.85, gap: 1.2, rate: 1, damage: 34 },
	Veteran: { interval: 5.85, gap: 1, rate: 1.18, damage: 50 },
} as const

export function startRun(difficulty: Difficulty) {
	const ammo: Record<
		Weapon,
		{ loaded: number; reserve: number; owned: boolean }
	> = {
		shotgun: {
			loaded: WEAPONS.shotgun.capacity,
			reserve: difficulty === 'Rookie' ? 13 : 7,
			owned: true,
		},
		m4: { loaded: 0, reserve: 0, owned: false },
		ak47: { loaded: 0, reserve: 0, owned: false },
	}
	const player = new Vector3(0, 1.66, 13)
	return {
		difficulty,
		health: 100,
		killer: undefined as Enemy | undefined,
		time: 0,
		kills: 0,
		downed: { drone: 0, hound: 0, sentinel: 0 },
		shots: 0,
		/** Shots with at least one pellet or round on an enemy. */
		hits: 0,
		weapon: 'shotgun' as Weapon,
		ammo,
		reload: 0,
		reloadQueued: false,
		cooldown: 0,
		/** How far sustained rifle fire has opened the spread, from 0 to 1. */
		bloom: 0,
		lastShot: -Infinity,
		player,
		lastPosition: player.clone(),
		velocity: new Vector3(),
		drones: [] as Drone[],
		hounds: [] as Hound[],
		sentinels: [] as Sentinel[],
		wrecks: [] as Robot[],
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
		gateTime: GATE_TIME,
		hold: 0,
		holdIndex: -1,
	}
}
export type Run = ReturnType<typeof startRun>
type Drone = {
	position: Vector3
	health: number
	phase: number
	flank: number
	size: number
	attackIn: number
	cue?: 'warning' | 'launch'
	dive?: Vector3
}

export function movePlayer(run: Run, delta: Vector3) {
	for (const axis of ['x', 'z'] as const) {
		const previous = run.player[axis]
		const limit = axis === 'x' ? 11.45 : 17.45
		run.player[axis] = MathUtils.clamp(previous + delta[axis], -limit, limit)
		for (const box of OBSTACLES) {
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
			health: DRONE_HEALTH,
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
	run.ammo.shotgun.reserve += earnedWaveBonus(run)
}

/** Rifles unlocked by the restored switches and not yet collected. */
export function availableRifles(run: Run) {
	const restored = run.powered.filter(Boolean).length
	return RIFLES.filter(
		({ weapon, switches }) => restored >= switches && !run.ammo[weapon].owned,
	)
}

export function nearbyRifle(run: Run) {
	return availableRifles(run).find(
		({ position }) => run.player.distanceTo(position) < 2.15,
	)
}

export function equip(run: Run, weapon: Weapon) {
	if (
		!run.health ||
		run.won ||
		run.weapon === weapon ||
		!run.ammo[weapon].owned
	)
		return false
	run.weapon = weapon
	run.lastShot = -Infinity
	run.bloom = 0
	run.reload = 0
	run.reloadQueued = false
	run.cooldown = Math.max(run.cooldown, 0.25)
	return true
}

/** Each crate provides one loaded rifle and one spare magazine per run. */
export function takeRifle(run: Run) {
	const pickup = nearbyRifle(run)
	if (!pickup || !run.health || run.won) return false
	const { weapon } = pickup
	const { capacity } = WEAPONS[weapon]
	run.ammo[weapon] = { loaded: capacity, reserve: capacity, owned: true }
	return equip(run, weapon)
}

/** An empty rifle takes longer, since the bolt has to be worked as well. */
export function reloadTime(run: Run) {
	const { loadTime, rackTime } = WEAPONS[run.weapon]
	return loadTime + (run.ammo[run.weapon].loaded ? 0 : rackTime)
}

/** One more drone hit would end the run. */
export function lowHealth(run: Run) {
	return run.health <= PACING[run.difficulty].damage
}

/** Three shells or eight rifle rounds at most, loaded and spare. */
export function lowAmmo(run: Run, weapon = run.weapon) {
	const { loaded, reserve } = run.ammo[weapon]
	return loaded + reserve <= (weapon === 'shotgun' ? 3 : 8)
}

/** The pump action must finish before the next shell can be inserted. */
export function reload(run: Run) {
	const ammo = run.ammo[run.weapon]
	const { capacity } = WEAPONS[run.weapon]
	if (run.reload > 0 || ammo.loaded === capacity || !ammo.reserve) return false
	if (run.cooldown > 0) {
		run.reloadQueued = true
		return false
	}
	run.reloadQueued = false
	run.reload = reloadTime(run)
	return true
}

/**
 * The widest angle a rifle round can stray, in radians. Aimed single shots are
 * precise. Moving, firing from the hip and holding the trigger all cost accuracy.
 */
export function rifleSpread(run: Run, aiming: boolean) {
	if (run.weapon === 'shotgun') return 0
	const { aimed, hip, sustained } = WEAPONS[run.weapon].spread
	const pace = run.velocity.length() / SPRINT_SPEED
	return (
		(aiming ? aimed : hip) +
		sustained * run.bloom * (aiming ? 0.8 : 1) +
		pace * (aiming ? 0.007 : 0.014)
	)
}

export function fire(run: Run, direction: Vector3, aiming: boolean) {
	const ammo = run.ammo[run.weapon]
	const weapon = WEAPONS[run.weapon]
	const shotgun = run.weapon === 'shotgun'
	if (run.cooldown > 0 || !ammo.loaded || (run.reload && !shotgun)) return
	run.reload = 0
	run.shots++
	run.lastShot = run.time
	run.cooldown = weapon.interval
	ammo.loaded--
	const impacts = []
	const wounds = new Map<Robot, { body: number; weak: number }>()
	const right = new Vector3(-direction.z, 0, direction.x).normalize()
	const up = right.clone().cross(direction)
	const pellets = shotgun ? 16 : 1
	// Scatter rounds evenly over the cone without a visible pattern.
	const chance = Math.abs(Math.sin(run.shots * 127.1) * 43758.5) % 1
	const stray = rifleSpread(run, aiming) * Math.sqrt(chance)
	if (!shotgun) run.bloom = Math.min(1, run.bloom + BLOOM_PER_ROUND)
	for (let i = 0; i < pellets; i++) {
		// Stratify the pattern so a well centred shot always connects.
		const angle = 2.4 * i + run.shots
		const spread = shotgun
			? Math.sqrt(i / 15) * (aiming ? 0.048 : 0.085)
			: stray
		const aim = direction
			.clone()
			.addScaledVector(right, Math.cos(angle) * spread)
			.addScaledVector(up, Math.sin(angle) * spread)
		const ray = new Ray(run.player, aim.normalize())
		let distance = distanceToCover(ray)
		let hit: Drone | undefined
		const point = new Vector3()
		for (const drone of run.drones) {
			ray.closestPointToPoint(drone.position, point)
			const range = point.distanceTo(ray.origin)
			if (range >= distance || range < 0.01) continue
			const delta = point.sub(drone.position).divideScalar(drone.size)
			// Pellets clip the rotors. A single round has to strike the body.
			const reach = shotgun ? 1.15 : 1
			if (delta.x ** 2 + delta.z ** 2 + (delta.y * 1.72) ** 2 > reach) continue
			distance = range
			hit = drone
		}
		let robot: Robot | undefined
		let damage = 0
		for (const target of robots(run)) {
			const contact = strike(target, ray)
			if (contact.distance >= distance) continue
			distance = contact.distance
			damage = contact.damage
			robot = target
			hit = undefined
		}
		if (robot) {
			const wound = wounds.get(robot) ?? { body: 0, weak: 0 }
			wound[damage > 1 ? 'weak' : 'body'] += damage * weapon.damage
			wounds.set(robot, wound)
		}
		if (hit) hit.health -= shotgun ? DRONE_HEALTH : weapon.damage
		if (hit && hit.health <= 0) {
			run.kills++
			run.downed.drone++
			run.waveKills++
			run.drones.splice(run.drones.indexOf(hit), 1)
			if (!enemiesLeft(run)) finishWave(run)
		}
		impacts.push({
			position: ray.at(distance, new Vector3()),
			hit: Boolean(hit),
			robot,
		})
	}
	for (const [robot, { body, weak }] of wounds) {
		// Plating caps a point-blank body shot. Only the head rewards precision.
		const damage = Math.min(body, MAX_BODY_DAMAGE) + weak
		if (!damageRobot(run, robot, damage)) continue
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
		const { rate } = PACING[run.difficulty]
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
	if (distanceToCover(ray) <= travel) return false
	position.addScaledVector(drone.dive, dt)
	if (position.distanceTo(run.player) > 0.88) return true
	hurt(run, PACING[run.difficulty].damage, 'drone')
	return false
}

export function update(run: Run, dt: number, interacting = false) {
	if (dt <= 0 || run.won || run.health === 0) return
	run.time += dt
	run.velocity
		.subVectors(run.player, run.lastPosition)
		.divideScalar(dt)
		.clampLength(0, SPRINT_SPEED)
	run.lastPosition.copy(run.player)
	run.cooldown = Math.max(0, run.cooldown - dt)
	// The rifle settles shortly after the trigger is released.
	if (run.time - run.lastShot > 0.16)
		run.bloom = Math.max(0, run.bloom - 3 * dt)
	if (run.reloadQueued && run.cooldown === 0) reload(run)
	if (run.reload > 0) {
		run.reload = Math.max(0, run.reload - dt)
		if (!run.reload) {
			const ammo = run.ammo[run.weapon]
			const missing = WEAPONS[run.weapon].capacity - ammo.loaded
			const count =
				run.weapon === 'shotgun' ? 1 : Math.min(missing, ammo.reserve)
			ammo.loaded += count
			ammo.reserve -= count
			if (run.weapon === 'shotgun') reload(run)
		}
	}
	run.spawnIn = Math.max(0, run.spawnIn - dt)
	if (!enemiesLeft(run) && !run.spawnIn) spawnWave(run)
	if (run.drones.length) {
		run.drones = run.drones.filter((drone) => advanceDrone(run, drone, dt))
		if (!enemiesLeft(run)) finishWave(run)
	}
	advanceRobots(run, dt)
	if (!run.health) return
	for (const [i, position] of CACHE.entries()) {
		if (!run.collected[i] && run.player.distanceTo(position) < 1.9) {
			run.collected[i] = true
			run.ammo.shotgun.reserve += 4
		}
	}
	run.drops = run.drops.filter(({ position, shells }) => {
		const { x, z } = run.player
		if (Math.hypot(x - position.x, z - position.z) > 1.35) return true
		run.ammo.shotgun.reserve += shells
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
