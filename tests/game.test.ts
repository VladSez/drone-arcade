import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ray, Vector3 } from 'three'
import {
	CACHE,
	EXIT,
	MEDKITS,
	GATE_TIME,
	LOAD_TIME,
	SWITCHES,
	SHOTGUN,
	SPRINT_SPEED,
	fire,
	jump,
	lowAmmo,
	lowHealth,
	movePlayer,
	reload,
	startRun,
	update,
	type Run,
} from '../src/simulation.ts'
import {
	LANDINGS,
	OBSTACLES,
	SHIPPING_BOXES,
	SECTIONS,
	clearPath,
	heading,
	openGround,
} from '../src/arena.ts'
import {
	HOUND_SCALE,
	SENTINEL_SCALE,
	drop,
	muzzle,
	strike,
	trace,
	type Robot,
} from '../src/ground.ts'
import { BARREL, bend, widen } from '../src/lens.ts'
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
	assert.equal(run.shells, 4)
	assert.equal(fire(run, direction, false), undefined)
	assert.equal(run.shells, 4)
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
	run.shells = 0
	run.reserve = 2
	assert.equal(fire(run, forward, false), undefined)
	assert.ok(reload(run))
	advance(run, LOAD_TIME + 0.1)
	assert.equal(run.shells, 1)
	assert.equal(run.reserve, 1)
	fire(run, forward, false)
	assert.equal(run.reload, 0)
	advance(run, 1)
	reload(run)
	advance(run, 1)
	assert.equal(run.shells, 1)
	assert.equal(run.reserve, 0)
	assert.equal(reload(run), false)
})

test('ammo cases are single-use', () => {
	const run = startRun('Normal')
	run.player.copy(CACHE[0])
	advance(run, 1)
	assert.equal(run.reserve, 11)
})

test('medkits heal once, never past full, and wait until they are needed', () => {
	const run = arena()
	run.player.copy(MEDKITS[0]).setY(1.66)
	advance(run, 0.5)
	assert.deepEqual(run.healed, [false, false])
	run.health = 30
	advance(run, 0.5)
	assert.equal(run.health, 65)
	assert.deepEqual(run.healed, [true, false])
	advance(run, 0.5)
	assert.equal(run.health, 65)
	run.health = 90
	run.player.copy(MEDKITS[1]).setY(1.66)
	advance(run, 0.5)
	assert.equal(run.health, 100)
	for (const spot of MEDKITS)
		for (const box of OBSTACLES)
			assert.ok(box.distanceToPoint(spot.clone().setY(0.5)) > 0.5)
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
	run.shells = 1
	run.reserve = 3
	assert.equal(lowAmmo(run), false)
	run.reserve = 2
	assert.equal(lowAmmo(run), true)
})

test('power boxes are solid from every side and still within reach', () => {
	for (const [i, box] of SWITCHES.entries()) {
		const inward = -Math.sign(box.x)
		for (const [x, z] of [
			[inward * 3, 0],
			[0.3 * inward, 2],
			[0.3 * inward, -2],
			[inward * 2, 2],
		]) {
			const run = arena()
			run.player.set(box.x + x, 1.66, box.z + z)
			for (let j = 0; j < 120; j++) {
				const step = box.clone().sub(run.player).setY(0)
				movePlayer(run, step.clampLength(0, 0.05))
				const { x: px, z: pz } = run.player
				assert.ok(Math.abs(px) < 11.12 || Math.abs(pz - box.z) > 0.53)
			}
			advance(run, 1.5, true)
			assert.equal(run.powered[i], true)
		}
	}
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
	assert.equal(run.shells, 5)
	assert.equal(run.reserve, 6)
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
	assert.equal(run.reserve, 8)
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
	assert.equal(run.reserve, 7)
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
/** A point on a sentinel facing the player, in the model's own units. */
function partOf(robot: Robot, x: number, y: number, z = 0) {
	return new Vector3(x, y, z).multiplyScalar(SENTINEL_SCALE).add(robot.position)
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
			for (const box of run.obstacles)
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

test('a hound that misses a leap into a crate breaks it and attacks again', () => {
	const run = arena()
	run.player.set(4, 1.66, 7.5)
	const hound = place(run, 'hound', 4, 10.83)
	for (let i = 0; i < 200; i++) {
		if (hound.state === 'leap') movePlayer(run, new Vector3(0.0385, 0, 0))
		update(run, 0.01)
		for (const box of run.obstacles)
			assert.ok(box.distanceToPoint(hound.position.clone().setY(0.5)) >= 0.36)
	}
	assert.notEqual(run.boxes.has(SECTIONS[2]), run.boxes.has(SECTIONS[3]))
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
	shootAt(shot, target, 0.55 * HOUND_SCALE)
	assert.equal(shot.hounds.length, 0)
	assert.equal(shot.kills, 1)
	assert.equal(shot.downed.hound, 1)
	assert.equal(shot.wrecks.length, 1)
})

test('sprinting away from a hound does not work, but sidestepping its jump does', () => {
	const corners = [
		[-1, 13],
		[-1, -15.5],
		[8.8, -15.5],
		[8.8, 1],
		[1, 3],
	].map(([x, z]) => new Vector3(x, 1.66, z))
	for (const difficulty of ['Rookie', 'Normal', 'Veteran'] as const) {
		for (const dodges of [false, true]) {
			const run = arena()
			run.difficulty = difficulty
			run.player.copy(corners[0])
			const hound = place(run, 'hound', 1, 16.5)
			const direction = new Vector3()
			let goal = 1
			let jumps = 0
			let before: string = hound.state
			for (let i = 0; i < 1200 && run.health === 100; i++) {
				if (run.player.distanceTo(corners[goal]) < 0.6)
					goal = (goal + 1) % corners.length
				heading(run.player, corners[goal], direction)
				if (hound.state === 'leap') {
					if (before !== 'leap') jumps++
					if (dodges) direction.set(hound.leap.z, 0, -hound.leap.x).normalize()
				}
				before = hound.state
				movePlayer(run, direction.multiplyScalar(SPRINT_SPEED * 0.01))
				update(run, 0.01)
				if (dodges && jumps && hound.state === 'recover') break
			}
			assert.ok(jumps > 0, difficulty + ': never jumped')
			assert.equal(run.health === 100, dodges, difficulty)
		}
	}
})

test('a jump clears a hound, lands where it started and cannot be chained in the air', () => {
	const run = arena()
	assert.equal(jump(run), true)
	let peak = 0
	let time = 0
	while (run.airborne) {
		assert.equal(jump(run), false)
		update(run, 0.01)
		peak = Math.max(peak, run.lift)
		time += 0.01
	}
	assert.ok(peak > 0.7 && peak < 0.8, String(peak))
	assert.ok(time > 0.65 && time < 0.75, String(time))
	assert.equal(run.player.y, 1.66)
	assert.equal(jump(run), false)
	advance(run, 0.2)
	assert.equal(jump(run), true)

	// Jumping with the leap avoids the bite. Jumping as it crouches does not.
	for (const cue of ['leap', 'crouch']) {
		const run = arena()
		const hound = place(run, 'hound', 0, 2)
		let jumped = false
		for (let i = 0; i < 400 && hound.state !== 'recover'; i++) {
			if (!jumped && hound.state === cue) jumped = jump(run)
			update(run, 0.01)
		}
		assert.ok(jumped)
		assert.equal(run.health, cue === 'leap' ? 100 : 80, cue)
	}
})

test('a jump does not carry the player into or over a crate', () => {
	const run = arena()
	const crate = OBSTACLES[1]
	run.player.set(4, 1.66, 8)
	for (let i = 0; i < 300; i++) {
		jump(run)
		movePlayer(run, new Vector3(0, 0, -SPRINT_SPEED * 0.01))
		update(run, 0.01)
		assert.ok(crate.distanceToPoint(run.player.clone().setY(1)) >= 0.37)
	}
})

test('a sentinel takes three body shots or one close headshot and drops shells', () => {
	const body = arena()
	const sentinel = place(body, 'sentinel', 0, 5)
	for (let i = 0; i < 3; i++) {
		assert.equal(body.kills, 0)
		shootAt(body, sentinel, 1.3 * SENTINEL_SCALE)
		body.cooldown = 0
	}
	assert.equal(body.kills, 1)
	assert.deepEqual([body.downed.sentinel, body.hits], [1, 3])
	const reserve = body.reserve
	body.player.set(0, 1.66, 5.5)
	advance(body, 0.02)
	assert.equal(body.reserve, reserve + 4)

	const head = arena()
	shootAt(head, place(head, 'sentinel', 0, 6.5), 1.74 * SENTINEL_SCALE)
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
	shootAt(stagger, target, 1.3 * SENTINEL_SCALE)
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
	const impacts = shootAt(run, sentinel, 1.76 * SENTINEL_SCALE)
	assert.ok(impacts?.some((impact) => impact.robot === sentinel))
})

test('a sentinel beside a crate keeps moving or firing', () => {
	// Player and starting position. Each pair used to trap it beside a crate.
	for (const [x, z, fromX, fromZ] of [
		[-10, -10, 0, -15],
		[-7, 10, 0, -15],
		[-3, 0, 0, -15],
		[4, -12, 0, -15],
		[7, -4, 0, -15],
		[11, 15, 0, -15],
		[-11, 6, -3.4, -7],
	]) {
		const run = arena()
		run.player.set(x, 1.66, z)
		const sentinel = place(run, 'sentinel', fromX, fromZ)
		const last = sentinel.position.clone()
		let idle = 0
		for (let t = 0; t < 30; t += 0.02) {
			run.health = 100
			update(run, 0.02)
			idle += 0.02
			const fired = run.events.some(({ type }) => type === 'shot')
			run.events.length = 0
			if (fired || last.distanceTo(sentinel.position) > 0.5) {
				last.copy(sentinel.position)
				idle = 0
			}
			assert.ok(idle < 4, `stuck with the player at ${x}, ${z}`)
		}
	}
})

test('the bodycam lens keeps the aim true and can be undone', () => {
	assert.deepEqual(bend(0, 0, 16 / 9), { x: 0, y: 0 })
	for (const aspect of [0.6, 1, 16 / 9, 21 / 9]) {
		for (const [x, y] of [
			[0.2, -0.1],
			[-0.7, 0.4],
			[1, 1],
			[30, -4],
		]) {
			const bent = bend(x, y, aspect)
			// The same mapping as the film shader, from the screen to the render.
			const longest = Math.max(aspect, 1)
			const radius =
				((bent.x * aspect) / longest) ** 2 + (bent.y / longest) ** 2
			const corner = (aspect * aspect + 1) / longest ** 2
			const squeeze = (1 + BARREL * radius) / (1 + BARREL * corner)
			assert.ok(Math.abs(bent.x * squeeze - x) < 1e-6)
			assert.ok(Math.abs(bent.y * squeeze - y) < 1e-6)
		}
	}
	// The corners stay filled, and the centre is as large as without the lens.
	const { x, y } = bend(1, 1, 16 / 9)
	assert.ok(Math.abs(x - 1) < 1e-6 && Math.abs(y - 1) < 1e-6)
	const half = (fov: number) => Math.tan((fov * Math.PI) / 360)
	const zoom = 1 + BARREL * 2
	assert.ok(Math.abs(half(widen(50, 1)) / zoom - half(50)) < 1e-9)
})

test('a shipping box stops the whole shell, clears the next shot and resets per run', () => {
	const run = startRun('Normal')
	advance(run, 0.02)
	const box = SHIPPING_BOXES[0]
	const center = box.getCenter(new Vector3())
	run.player.copy(center).add(new Vector3(0, 0, 2))
	run.drones[0].position.copy(center).add(new Vector3(0, 0, -0.7))
	const impacts = fire(run, forward, true)
	assert.ok(impacts?.every((impact) => impact.box === box))
	assert.equal(run.smashed.size, 1)
	assert.equal(run.boxes.has(box), false)
	assert.equal(run.hits, 0)
	assert.equal(run.kills, 0)
	assert.ok(startRun('Normal').boxes.has(box))
	run.cooldown = 0
	fire(run, forward, true)
	assert.equal(run.kills, 1)
	assert.equal(run.hits, 1)
})

test('a dive breaks a small box without crediting a kill', () => {
	const run = startRun('Normal')
	advance(run, 0.02)
	const box = SHIPPING_BOXES[0]
	const drone = run.drones[0]
	box.getCenter(drone.position)
	drone.position.z += 0.7
	drone.dive = forward.clone().multiplyScalar(13)
	advance(run, 0.1)
	assert.equal(run.boxes.has(box), false)
	assert.ok(!run.drones.includes(drone))
	assert.equal(run.kills, 0)
})

test('a hound loses the struck leg, slows down and can still bite', () => {
	const run = arena()
	const hound = place(run, 'hound', 0, 5.2)
	const aim = new Vector3(0.19, 0.21, 0.3)
		.multiplyScalar(HOUND_SCALE)
		.add(hound.position)
		.sub(run.player)
		.normalize()
	fire(run, aim, true)
	assert.deepEqual([...hound.broken], ['leftLeg'])
	assert.ok(hound.health > 0)
	assert.equal(strike(hound, new Ray(run.player, aim)).distance, Infinity)
	advance(run, 0.38)
	assert.ok(hound.speed > 2 && hound.speed < 3)
	advance(run, 1.8)
	assert.ok(run.health < 100)
})

test('a sentinel with one arm fires a single round and losing both ends the fight', () => {
	const run = arena()
	const robot = place(run, 'sentinel', 0, 4)
	fire(run, partOf(robot, 0.3, 1.43).sub(run.player).normalize(), true)
	assert.deepEqual([...robot.broken], ['leftArm'])
	advance(run, 3.55)
	assert.equal(run.events.filter((event) => event.type === 'shot').length, 1)
	assert.equal(run.health, 89)
	fire(run, partOf(robot, -0.3, 1.43).sub(run.player).normalize(), true)
	assert.ok(robot.broken.has('rightArm'))
	assert.equal(run.kills, 1)
	assert.equal(run.drops.length, 1)
})

test('a rotated sentinel limps after a leg hit and keeps its damaged leg targetable', () => {
	const run = arena()
	run.player.z = 12
	const robot = place(run, 'sentinel', -8, 12)
	const direction = new Vector3(-8, 0.48, 11.85).sub(run.player).normalize()
	fire(run, direction, true)
	assert.deepEqual([...robot.broken], ['leftLeg'])
	assert.ok(strike(robot, new Ray(run.player, direction)).damage > 0)
	advance(run, 1.1)
	assert.ok(robot.speed > 0.7 && robot.speed < 1)
})

test('the aiming beam stops at a wooden box and only firing breaks it', () => {
	const run = arena()
	run.player.set(3.56, 1.66, 9)
	const sentinel = place(run, 'sentinel', 3.56, 3)
	assert.ok(sentinel.kind === 'sentinel')
	sentinel.state = 'burst'
	sentinel.aim.set(3.56, 1.75, 9)
	const box = SHIPPING_BOXES[0]
	assert.equal(trace(run, sentinel).box, box)
	assert.ok(run.boxes.has(box))
	update(run, 0.01)
	assert.equal(run.health, 100)
	assert.ok(run.smashed.has(box))
	assert.equal(trace(run, sentinel).hit, true)
})

test('a barrel projecting past a crate corner cannot shoot through the near face', () => {
	const run = arena()
	run.player.set(5, 1.66, 2)
	const sentinel = place(run, 'sentinel', 2.61, 5.28)
	assert.ok(sentinel.kind === 'sentinel')
	sentinel.state = 'burst'
	sentinel.yaw = 2.5
	sentinel.aim.copy(run.player).setY(1.28)
	const tip = muzzle(sentinel)
	assert.ok(tip.z < 4.9)
	const beam = trace(run, sentinel)
	assert.equal(beam.hit, false)
	assert.ok(beam.end.z > tip.z)
	assert.ok(Math.abs(beam.end.x - 2.94) < 1e-6)
	advance(run, 0.4)
	const shots = run.events.filter((event) => event.type === 'shot')
	assert.equal(shots.length, 3)
	assert.ok(shots.every((shot) => shot.end?.equals(beam.end)))
	assert.equal(run.health, 100)
})

test('a machine crossing a locked beam intercepts the round', () => {
	const run = startRun('Normal')
	update(run, 0.01)
	const sentinel = place(run, 'sentinel', 0, 6)
	assert.ok(sentinel.kind === 'sentinel')
	sentinel.state = 'burst'
	sentinel.aim.copy(run.player).setY(1.28)
	const drone = run.drones[0]
	drone.position.set(0, 1.36, 10)
	assert.equal(trace(run, sentinel).hit, false)
	update(run, 0.01)
	assert.equal(run.health, 100)
	drone.position.x = 2
	assert.equal(trace(run, sentinel).hit, true)
	const hound = place(run, 'hound', 0, 10)
	hound.position.y = 0.62
	assert.equal(trace(run, sentinel).hit, false)
})

test('shooting off a hand leaves its arm intact and disables that grip', () => {
	const run = arena()
	const robot = place(run, 'sentinel', 0, 6)
	const direction = partOf(robot, 0.14, 1.01, 0.385).sub(run.player).normalize()
	fire(run, direction, true)
	assert.deepEqual([...robot.broken], ['leftHand'])
	assert.notEqual(
		strike(robot, new Ray(run.player, direction)).zone,
		'leftHand',
	)
	assert.equal(
		strike(
			robot,
			new Ray(run.player, partOf(robot, 0.3, 1.44).sub(run.player).normalize()),
		).zone,
		'leftArm',
	)
	advance(run, 3.55)
	assert.equal(run.events.filter((event) => event.type === 'shot').length, 1)
})

test('a close leg blast or repeated hits on a stripped leg collapse the sentinel', () => {
	for (const [range, shots] of [
		[3, 1],
		[6, 2],
	]) {
		const run = arena()
		const robot = place(run, 'sentinel', 0, 9 - range)
		const aim = partOf(robot, 0.15, 0.42).sub(run.player).normalize()
		for (let i = 0; i < shots; i++) {
			assert.ok(robot.health > 0)
			run.cooldown = 0
			fire(run, aim, true)
			assert.equal(robot.impact?.zone, 'leftLeg')
		}
		assert.equal(robot.state, 'dead')
		assert.equal(run.kills, 1)
		assert.equal(run.drops.length, 1)
	}
})

test('each half absorbs its breaking shell and opens a separate lane', () => {
	const run = startRun('Normal')
	advance(run, 0.01)
	const [left, right] = SECTIONS
	run.player.set(-5.25, 1.66, 11)
	const drone = run.drones[0]
	drone.position.set(-5.25, 1.66, 5)
	const other = startRun('Normal')
	assert.ok(!openGround(run.player, drone.position, run.obstacles))
	const impacts = fire(run, forward, true)
	assert.ok(impacts?.every((impact) => impact.box === right))
	assert.equal(run.kills, 0)
	assert.ok(run.smashed.has(right))
	assert.ok(run.smashed.has(SHIPPING_BOXES[2]))
	assert.ok(run.boxes.has(left))
	assert.ok(openGround(run.player, drone.position, run.obstacles))
	assert.ok(clearPath(run.player, drone.position, run.obstacles))
	assert.ok(!openGround(run.player, drone.position, other.obstacles))
	assert.ok(other.boxes.has(right))
	run.cooldown = 0
	fire(run, forward, true)
	assert.equal(run.kills, 1)
	for (let i = 0; i < 50; i++) movePlayer(run, new Vector3(0, 0, -0.1))
	assert.ok(run.player.z < right.min.z)

	run.player.set(-6.75, 1.66, 11)
	for (let i = 0; i < 50; i++) movePlayer(run, new Vector3(0, 0, -0.1))
	assert.ok(run.player.z > left.max.z)
	run.cooldown = 0
	fire(run, forward, true)
	assert.ok(run.smashed.has(left))
})

test('only the load on the destroyed half breaks and a hound can cross the gap', () => {
	const run = arena()
	run.player.set(3.5, 1.66, 9)
	const hound = place(run, 'hound', 3.5, 3)
	const aim = new Vector3(3.5, 0.8, 7).sub(run.player).normalize()
	fire(run, aim, true)
	assert.ok(!run.boxes.has(SHIPPING_BOXES[0]))
	assert.ok(run.boxes.has(SHIPPING_BOXES[1]))
	assert.ok(run.boxes.has(SECTIONS[3]))
	advance(run, 0.7)
	assert.ok(hound.position.z > 5)
	assert.ok(hound.position.x > 3 && hound.position.x < 4)
})

test('a diving drone breaks one section without kill credit', () => {
	const run = startRun('Normal')
	advance(run, 0.01)
	const drone = run.drones[0]
	drone.position.set(-6.75, 1.5, 10)
	drone.dive = forward.clone().multiplyScalar(13)
	advance(run, 0.1)
	assert.ok(run.smashed.has(SECTIONS[0]))
	assert.ok(run.boxes.has(SECTIONS[1]))
	assert.ok(!run.drones.includes(drone))
	assert.equal(run.kills, 0)
})

test('the laser leaves cover intact and a full rifle burst breaks one half', () => {
	const run = arena()
	run.player.set(-5.25, 1.66, 11)
	const sentinel = place(run, 'sentinel', -5.25, 4)
	assert.ok(sentinel.kind === 'sentinel')
	sentinel.state = 'burst'
	sentinel.aim.copy(run.player).setY(1.28)
	for (let i = 0; i < 5; i++)
		assert.equal(trace(run, sentinel).box, SECTIONS[1])
	advance(run, 0.2)
	assert.ok(run.boxes.has(SECTIONS[1]))
	advance(run, 0.1)
	assert.ok(run.smashed.has(SECTIONS[1]))
	assert.ok(run.boxes.has(SECTIONS[0]))
	assert.equal(run.health, 100)
	assert.equal(trace(run, sentinel).hit, true)
})

test('a shot on the centre seam opens just one half of a fresh crate', () => {
	const run = arena()
	run.player.set(-6, 1.66, 11)
	const impacts = fire(run, forward, true)
	assert.ok(impacts?.some(({ box }) => box === SECTIONS[0]))
	assert.ok(impacts?.some(({ box }) => box === SECTIONS[1]))
	assert.notEqual(run.boxes.has(SECTIONS[0]), run.boxes.has(SECTIONS[1]))
})

test('a hound smashes the crate half that hides the player, then bites', () => {
	const run = arena()
	run.player.set(-5.25, 1.66, 9.5)
	const hound = place(run, 'hound', -5.25, 5.5)
	while (hound.state !== 'leap' && run.time < 2) update(run, 0.01)
	assert.equal(hound.state, 'leap')
	assert.ok(run.boxes.has(SECTIONS[1]))
	advance(run, 0.5)
	assert.ok(run.smashed.has(SECTIONS[1]))
	// The box resting on that half falls with it.
	assert.ok(run.smashed.has(SHIPPING_BOXES[2]))
	assert.ok(run.boxes.has(SECTIONS[0]))
	assert.equal(run.health, 100)
	advance(run, 3)
	assert.ok(run.health < 100)
})

test('a hound breaks the crate with its first leap at any frame rate', () => {
	// The game never takes a step longer than 0.1 s.
	for (const dt of [0.1, 0.05, 1 / 30, 1 / 60, 1 / 120]) {
		for (let z = 4.6; z < 5.6; z += 0.05) {
			const run = arena()
			run.player.set(-5.25, 1.66, 9.5)
			const hound = place(run, 'hound', -5.25, z)
			while (hound.state !== 'leap' && run.time < 3) update(run, dt)
			while (hound.state === 'leap') update(run, dt)
			assert.ok(run.smashed.has(SECTIONS[1]), `from ${z} with steps of ${dt}`)
		}
	}
})

test('a hound runs around a crate while the player keeps moving', () => {
	const run = arena()
	run.player.set(-7, 1.66, 9.5)
	const hound = place(run, 'hound', -6, 5.5)
	for (let i = 0; i < 60; i++) {
		movePlayer(run, new Vector3(0.04, 0, 0))
		update(run, 0.01)
		assert.equal(hound.state, 'chase')
	}
	assert.equal(run.smashed.size, 0)
})

test('a leap along the side of a crate does not break it', () => {
	const run = arena()
	const hound = place(run, 'hound', -4.1, 8.8)
	assert.ok(hound.kind === 'hound')
	hound.state = 'leap'
	hound.leap.set(-1.5, 0, -9)
	advance(run, 0.45)
	assert.equal(run.smashed.size, 0)
	assert.ok(hound.position.z < 7.5)
})

test('metal wagons survive a hound and a sentinel', () => {
	for (const kind of ['hound', 'sentinel'] as const) {
		const run = arena()
		run.player.set(-9.4, 1.66, 0)
		const robot = place(run, kind, -9.4, 3)
		if (robot.kind === 'hound') {
			robot.state = 'leap'
			robot.leap.set(-9, 0, 0)
		} else {
			robot.state = 'burst'
			robot.aim.set(-11.5, 1.28, 0)
		}
		const { obstacles } = run
		advance(run, 0.5)
		assert.equal(run.smashed.size, 0)
		assert.equal(run.obstacles, obstacles)
	}
})

test('a sentinel shoots through the crate that hides the player', () => {
	const run = arena()
	run.player.set(-5.25, 1.66, 9.5)
	const sentinel = place(run, 'sentinel', -5.25, 2)
	while (sentinel.state !== 'aim' && run.time < 3) update(run, 0.01)
	assert.equal(sentinel.state, 'aim')
	assert.equal(run.smashed.size, 0)
	advance(run, 1.6)
	assert.ok(run.smashed.has(SECTIONS[1]) || run.smashed.has(SECTIONS[0]))
	// The wood takes the whole first burst.
	assert.equal(run.health, 100)
	advance(run, 4)
	assert.ok(run.health < 100)
})

test('a sentinel does not waste rounds on a crate far from the player', () => {
	const run = arena()
	run.player.set(-3, 1.66, 9)
	const sentinel = place(run, 'sentinel', -3, -4.5)
	advance(run, 1.6)
	assert.notEqual(sentinel.state, 'aim')
	assert.equal(run.smashed.size, 0)
})

test('a drone shot down beside a crate takes the near half with it', () => {
	for (const [gap, breaks] of [
		[0.6, true],
		[1.6, false],
	] as const) {
		const run = startRun('Normal')
		advance(run, 0.01)
		const [left, right] = SECTIONS
		run.player.set(right.max.x + gap, 1.66, 12)
		run.drones[0].position.set(right.max.x + gap, 1.66, 8)
		fire(run, forward, true)
		assert.equal(run.kills, 1)
		assert.equal(run.smashed.has(right), breaks)
		assert.ok(run.boxes.has(left))
	}
})

test('a run uses the stats of the weapon it carries', () => {
	const weapon = {
		...SHOTGUN,
		pellets: 1,
		spread: 0,
		damage: 5,
		cooldown: 0.1,
		capacity: 3,
		loadTime: 0.2,
	}
	const run = startRun('Normal', weapon)
	run.spawnIn = 999
	drop(run, 'sentinel', 0)
	const [sentinel] = run.sentinels
	sentinel.position.set(run.player.x, 0, run.player.z - 4)
	const chest = sentinel.position.clone().setY(1.36 * SENTINEL_SCALE)
	const direction = chest.sub(run.player).normalize()
	const { health } = sentinel
	assert.equal(fire(run, direction, false)?.length, 1)
	assert.equal(health - sentinel.health, 5)
	assert.equal(run.shells, 2)
	assert.equal(fire(run, direction, false), undefined)
	advance(run, 0.11)
	assert.ok(fire(run, direction, false))
	advance(run, 0.11)
	reload(run)
	advance(run, 0.45)
	assert.equal(run.shells, 3)
})

test('robots told to wait stand still, then attack', () => {
	for (const kind of ['hound', 'sentinel'] as const) {
		const run = startRun('Normal')
		run.spawnIn = 999
		drop(run, kind, 0)
		const [robot] = [...run.hounds, ...run.sentinels]
		robot.position.set(0, 0, 7)
		robot.state = kind === 'hound' ? 'chase' : 'walk'
		robot.wait = 10
		advance(run, 9.9)
		assert.equal(run.health, 100)
		assert.ok(robot.position.distanceTo(new Vector3(0, 0, 7)) < 0.01)
		advance(run, 8)
		assert.ok(run.health < 100, kind + ' attacks after waiting')
	}
})
