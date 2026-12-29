import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import {
	CACHE,
	EXIT,
	GATE_TIME,
	RIFLES,
	WEAPONS,
	SWITCHES,
	SPRINT_SPEED,
	fire,
	lowAmmo,
	lowHealth,
	movePlayer,
	reload,
	startRun,
	takeRifle,
	update,
	type Run,
} from '../src/simulation.ts'
import { LANDINGS, OBSTACLES, openGround } from '../src/arena.ts'
import { drop, muzzle, trace, type Robot } from '../src/ground.ts'
import { playthrough } from './player.ts'

const forward = new Vector3(0, 0, -1)
function advance(run: Run, seconds: number, interacting = false) {
	for (let i = 0; i < Math.round(seconds * 100); i++)
		update(run, 0.01, interacting)
}

test('a centered blast drops a drone, costs one shell and requires cycling', () => {
	const run = startRun('Normal')
	advance(run, 1)
	const direction = run.drones[0].position.clone().sub(run.player).normalize()
	assert.ok(fire(run, direction, true)?.some((impact) => impact.hit))
	assert.equal(run.kills, 1)
	assert.equal(run.downed.drone, 1)
	assert.equal(run.ammo.shotgun.loaded, 4)
	assert.equal(fire(run, direction, false), undefined)
	assert.equal(run.ammo.shotgun.loaded, 4)
})

test('a shell counts as one hit however many pellets land, and a miss as none', () => {
	const run = startRun('Normal')
	advance(run, 1)
	const direction = run.drones[0].position.clone().sub(run.player).normalize()
	fire(run, direction.clone().negate(), true)
	assert.deepEqual([run.shots, run.hits], [1, 0])
	advance(run, 1)
	direction.copy(run.drones[0].position).sub(run.player).normalize()
	fire(run, direction, true)
	assert.deepEqual([run.shots, run.hits], [2, 1])
})

test('shooting interrupts a single-shell reload without losing reserve shells', () => {
	const run = startRun('Normal')
	run.ammo.shotgun.loaded = 0
	run.ammo.shotgun.reserve = 2
	assert.equal(fire(run, forward, false), undefined)
	assert.ok(reload(run))
	advance(run, WEAPONS.shotgun.loadTime + 0.1)
	assert.equal(run.ammo.shotgun.loaded, 1)
	assert.equal(run.ammo.shotgun.reserve, 1)
	fire(run, forward, false)
	assert.equal(run.reload, 0)
	advance(run, 1)
	reload(run)
	advance(run, 1)
	assert.equal(run.ammo.shotgun.loaded, 1)
	assert.equal(run.ammo.shotgun.reserve, 0)
	assert.equal(reload(run), false)
})

test('ammo cases are single-use', () => {
	const run = startRun('Normal')
	run.player.copy(CACHE[0])
	advance(run, 1)
	assert.equal(run.ammo.shotgun.reserve, 11)
})

test('health is low once another drone hit would be fatal', () => {
	for (const [difficulty, damage] of [
		['Rookie', 20],
		['Normal', 34],
		['Veteran', 50],
	] as const) {
		const run = startRun(difficulty)
		assert.equal(lowHealth(run), false)
		run.health = damage + 1
		assert.equal(lowHealth(run), false)
		run.health = damage
		assert.equal(lowHealth(run), true)
	}
})

test('ammo is low at three shells, counting loaded and spare', () => {
	const run = startRun('Normal')
	assert.equal(lowAmmo(run), false)
	run.ammo.shotgun.loaded = 1
	run.ammo.shotgun.reserve = 3
	assert.equal(lowAmmo(run), false)
	run.ammo.shotgun.reserve = 2
	assert.equal(lowAmmo(run), true)
	// A full rifle in hand is not low, even while shells are.
	run.powered.fill(true)
	run.player.copy(RIFLES[0].position)
	assert.ok(takeRifle(run))
	assert.equal(lowAmmo(run), false)
	assert.equal(lowAmmo(run, 'shotgun'), true)
})

test('crates stop the player, pellets and diving drones', () => {
	const run = startRun('Normal')
	advance(run, 0.01)
	run.player.x = -6
	for (let i = 0; i < 100; i++) movePlayer(run, new Vector3(0, 0, -0.05))
	assert.ok(run.player.z > 9)
	const drone = run.drones[0]
	drone.position.set(-6, 1.66, 6)
	drone.dive = new Vector3(0, 0, 12)
	fire(run, forward, true)
	assert.equal(run.kills, 0)
	advance(run, 0.5)
	assert.equal(run.health, 100)
	assert.equal(run.drones.length, 0)
})

test('a committed dive can be dodged, and standing still is lethal', () => {
	const idle = startRun('Normal')
	advance(idle, 17)
	assert.equal(idle.health, 0)
	assert.equal(idle.killer, 'drone')
	const run = startRun('Normal')
	advance(run, 6.03)
	assert.ok(run.drones[0].dive)
	for (let i = 0; i < 45; i++) {
		movePlayer(run, new Vector3(-0.063, 0, 0))
		update(run, 0.01)
	}
	advance(run, 1)
	assert.equal(run.health, 100)
})

test('losing contact resets a switch, and extraction requires both switches and the timer', () => {
	const run = startRun('Normal')
	run.spawnIn = 200
	run.player.copy(EXIT)
	advance(run, 1)
	assert.equal(run.won, false)
	run.player.copy(SWITCHES[0])
	advance(run, 1, true)
	advance(run, 0.1)
	advance(run, 0.6, true)
	assert.equal(run.powered[0], false)
	advance(run, 1, true)
	assert.equal(run.gateTime, GATE_TIME)
	run.player.copy(SWITCHES[1])
	advance(run, 1.4, true)
	run.player.copy(EXIT)
	run.drones = []
	run.hounds = []
	run.sentinels = []
	run.spawnIn = 200
	advance(run, GATE_TIME - 1)
	assert.equal(run.won, false)
	advance(run, 1)
	assert.equal(run.won, true)
})

test('a runner can traverse the depot, defend the gate and extract with finite ammo', () => {
	const run = playthrough('Normal', { reaction: 0.2, error: 0.02, dodge: 1 })
	assert.ok(run.won)
	assert.ok(run.kills >= 5)
})

test('reload pressed while cycling the pump starts as soon as it closes', () => {
	const run = startRun('Normal')
	fire(run, forward, false)
	reload(run)
	advance(run, 0.5)
	assert.equal(run.reload, 0)
	advance(run, 1)
	assert.equal(run.ammo.shotgun.loaded, 5)
	assert.equal(run.ammo.shotgun.reserve, 6)
})

test('waves build from drones to hounds, then add a sentinel after a switch', () => {
	const run = startRun('Normal')
	function next() {
		run.drones = []
		run.hounds = []
		run.sentinels = []
		run.health = 100
		run.spawnIn = 0
		update(run, 0.01)
		return [run.drones.length, run.hounds.length, run.sentinels.length]
	}
	assert.deepEqual(
		[next(), next(), next()],
		[
			[1, 0, 0],
			[2, 0, 0],
			[0, 2, 0],
		],
	)
	assert.equal(next()[2], 0)
	run.powered[0] = true
	assert.deepEqual(next(), [0, 0, 1])
	run.powered[1] = true
	assert.deepEqual(next(), [0, 1, 1])
	for (let i = 0; i < 12; i++) {
		const [drones, hounds, sentinels] = next()
		assert.ok(drones + hounds + sentinels <= 3)
		assert.ok(sentinels <= 1)
	}
})

test('restoring a switch early still brings hounds before a sentinel', () => {
	const run = startRun('Normal')
	update(run, 0.01)
	assert.equal(run.drones.length, 1)
	run.powered[0] = true
	const waves = [0, 1].map(() => {
		run.drones = []
		run.hounds = []
		run.spawnIn = 0
		update(run, 0.01)
		return [run.hounds.length, run.sentinels.length]
	})
	assert.deepEqual(waves, [
		[2, 0],
		[0, 1],
	])
})

test('clearing a pair of drones allows time to cycle and earns a shell', () => {
	const run = startRun('Normal')
	run.wave = 1
	advance(run, 0.02)
	const [first, second] = run.drones
	assert.ok(second.attackIn - first.attackIn > 0.78)
	fire(run, first.position.clone().sub(run.player).normalize(), true)
	advance(run, 0.8)
	fire(run, second.position.clone().sub(run.player).normalize(), true)
	assert.equal(run.drones.length, 0)
	assert.equal(run.ammo.shotgun.reserve, 8)
})

test('shooting only one of a pair earns no spare shell', () => {
	const run = startRun('Normal')
	advance(run, 7)
	advance(run, run.spawnIn + 0.02)
	assert.equal(run.drones.length, 2)
	fire(run, run.drones[0].position.clone().sub(run.player).normalize(), true)
	advance(run, 5.8)
	assert.equal(run.drones.length, 0)
	assert.equal(run.kills, 1)
	assert.equal(run.ammo.shotgun.reserve, 7)
})

test('steady strafing gets intercepted, but reversing after launch evades the dive', () => {
	for (const speed of [3.85, -3.85, SPRINT_SPEED, -SPRINT_SPEED]) {
		for (const reverse of [false, true]) {
			const run = startRun('Normal')
			advance(run, 5.4)
			for (let i = 0; i < 170; i++) {
				const direction = reverse && i >= 72 ? -1 : 1
				movePlayer(run, new Vector3(direction * speed * 0.01, 0, 0))
				update(run, 0.01)
			}
			assert.equal(run.health, reverse ? 100 : 66)
		}
	}
})

function arena() {
	const run = startRun('Normal')
	run.spawnIn = 999
	run.player.set(0, 1.66, 9)
	return run
}
function place(run: Run, kind: Robot['kind'], x: number, z: number) {
	drop(run, kind, 0)
	const robot = (kind === 'hound' ? run.hounds : run.sentinels)[0]
	robot.position.set(x, 0, z)
	robot.state = kind === 'hound' ? 'chase' : 'walk'
	robot.yaw = Math.atan2(run.player.x - x, run.player.z - z)
	return robot
}
function shootAt(run: Run, robot: Robot, height: number) {
	const target = robot.position.clone().setY(height)
	return fire(run, target.sub(run.player).normalize(), true)
}

test('robots drop onto clear floor away from the player', () => {
	for (const spot of LANDINGS)
		for (const box of OBSTACLES)
			assert.ok(box.distanceToPoint(spot.clone().setY(0.5)) > 0.42)
	const run = arena()
	drop(run, 'hound', 0)
	drop(run, 'hound', 1)
	drop(run, 'sentinel', 0)
	for (const robot of [...run.hounds, ...run.sentinels])
		assert.ok(robot.position.clone().setY(1.66).distanceTo(run.player) > 6)
	advance(run, 1.8)
	for (const robot of [...run.hounds, ...run.sentinels])
		assert.equal(robot.position.y, 0)
})

test('hounds find a way around cover from every landing', () => {
	for (const spot of LANDINGS) {
		const run = arena()
		run.player.set(6, 1.66, -3.5)
		const hound = place(run, 'hound', spot.x, spot.z)
		for (let i = 0; i < 1200 && run.health === 100; i++) {
			update(run, 0.01)
			for (const box of OBSTACLES)
				assert.ok(box.distanceToPoint(hound.position.clone().setY(0.5)) > 0.05)
		}
		assert.ok(run.health < 100, 'stuck from ' + spot.toArray())
	}
})

test('a flanking hound clears the corner of a crate and reaches the player', () => {
	const run = arena()
	run.player.set(0.8, 1.66, -7)
	place(run, 'hound', 7, 9.5)
	advance(run, 6)
	assert.ok(run.health < 100)
})

test('a hound that misses a leap against a crate stays clear and attacks again', () => {
	const run = arena()
	run.player.set(4, 1.66, 7.5)
	const hound = place(run, 'hound', 4, 10.83)
	const crate = OBSTACLES[1]
	for (let i = 0; i < 200; i++) {
		if (hound.state === 'leap') movePlayer(run, new Vector3(0.0385, 0, 0))
		update(run, 0.01)
		assert.ok(crate.distanceToPoint(hound.position) >= 0.36)
	}
	assert.equal(run.health, 100)
	advance(run, 2)
	assert.ok(run.health < 100)
})

test('a hound bites a still player, misses a sidestep and dies to one shell', () => {
	const still = arena()
	place(still, 'hound', 0, 2)
	advance(still, 2.5)
	assert.equal(still.health, 80)
	assert.equal(still.killer, undefined)
	still.health = 20
	advance(still, 4)
	assert.equal(still.killer, 'hound')

	const dodge = arena()
	const hound = place(dodge, 'hound', 0, 2)
	for (let i = 0; i < 300 && hound.state !== 'recover'; i++) {
		if (hound.state === 'leap') movePlayer(dodge, new Vector3(0.0385, 0, 0))
		update(dodge, 0.01)
	}
	assert.equal(dodge.health, 100)

	const shot = arena()
	const target = place(shot, 'hound', 0, 3)
	shootAt(shot, target, 0.55)
	assert.equal(shot.hounds.length, 0)
	assert.equal(shot.kills, 1)
	assert.equal(shot.downed.hound, 1)
	assert.equal(shot.wrecks.length, 1)
})

test('a sentinel takes three body shots or one close headshot and drops shells', () => {
	const body = arena()
	const sentinel = place(body, 'sentinel', 0, 5)
	for (let i = 0; i < 3; i++) {
		assert.equal(body.kills, 0)
		shootAt(body, sentinel, 1.3)
		body.cooldown = 0
	}
	assert.equal(body.kills, 1)
	assert.deepEqual([body.downed.sentinel, body.hits], [1, 3])
	const reserve = body.ammo.shotgun.reserve
	body.player.set(0, 1.66, 5.5)
	advance(body, 0.02)
	assert.equal(body.ammo.shotgun.reserve, reserve + 4)

	const head = arena()
	shootAt(head, place(head, 'sentinel', 0, 6.5), 1.74)
	assert.equal(head.kills, 1)
})

test('the laser warns first, a late sidestep dodges and a solid hit interrupts', () => {
	const still = arena()
	const shooter = place(still, 'sentinel', 0, 1)
	let warned = 0
	for (let i = 0; i < 600 && still.health === 100; i++) {
		if (shooter.state === 'aim') warned += 0.01
		update(still, 0.01)
	}
	assert.ok(warned > 1)
	advance(still, 0.5)
	assert.equal(still.health, 67)
	still.health = 11
	advance(still, 6)
	assert.equal(still.killer, 'sentinel')

	const dodge = arena()
	const other = place(dodge, 'sentinel', 0, 1)
	for (let i = 0; i < 600; i++) {
		if (other.state === 'aim' && other.timer > 0.88) {
			for (let j = 0; j < 80; j++) {
				movePlayer(dodge, new Vector3(0.0385, 0, 0))
				update(dodge, 0.01)
			}
			break
		}
		update(dodge, 0.01)
	}
	assert.equal(dodge.health, 100)

	const stagger = arena()
	const target = place(stagger, 'sentinel', 0, 5)
	while (target.state !== 'aim') update(stagger, 0.01)
	shootAt(stagger, target, 1.3)
	assert.equal(target.state, 'stagger')
})

test('a low crate blocks rifle rounds while the player can still see the head', () => {
	const run = arena()
	// The crate at (4, 6) is 1.35 m tall.
	run.player.set(4, 1.66, 7.5)
	const sentinel = place(run, 'sentinel', 4, 1)
	sentinel.aim.copy(run.player).setY(1.28)
	assert.ok(!openGround(muzzle(sentinel), run.player))
	assert.equal(trace(run, sentinel).hit, false)
	const impacts = shootAt(run, sentinel, 1.76)
	assert.ok(impacts?.some((impact) => impact.robot === sentinel))
})
