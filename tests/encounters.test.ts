import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import {
	encounterCamera,
	encounterKeyDown,
	firstEncounter,
} from '../src/encounters.ts'
import { type Enemy, type Robot, drop } from '../src/ground.ts'
import { type Drone, startRun, update } from '../src/simulation.ts'

function scene() {
	const run = startRun('Normal')
	const seen = new Set<Enemy>()
	const camera = new PerspectiveCamera(72, 16 / 9)
	function focus(subject: Drone | Robot) {
		const point = subject.position.clone()
		if ('kind' in subject) point.y += subject.kind === 'hound' ? 0.8 : 2.1
		return point
	}
	function check() {
		camera.position.copy(run.player)
		camera.updateMatrixWorld()
		return firstEncounter(run, seen, camera, focus)
	}
	return { run, camera, seen, check }
}

test('a sidestep held during the card survives Space dismissal without a second press', () => {
	const keys = new Set<string>()
	assert.equal(
		encounterKeyDown(keys, { code: 'KeyD', repeat: false }),
		undefined,
	)
	assert.equal(
		encounterKeyDown(keys, { code: 'Space', repeat: false }),
		'dismiss',
	)
	assert.deepEqual(keys, new Set(['KeyD']))
})

test('the card keeps held sprint and look controls without queuing actions', () => {
	const keys = new Set<string>()
	for (const code of [
		'ShiftLeft',
		'KeyW',
		'ArrowRight',
		'KeyE',
		'KeyJ',
		'KeyR',
		'Enter',
	]) {
		assert.equal(encounterKeyDown(keys, { code, repeat: false }), undefined)
	}
	assert.equal(
		encounterKeyDown(keys, { code: 'Space', repeat: true }),
		undefined,
	)
	assert.deepEqual(keys, new Set(['ShiftLeft', 'KeyW', 'ArrowRight']))
})

test('the first drone approaches before its introduction and leaves time to dodge', () => {
	const { run, seen, check } = scene()
	update(run, 1 / 90)
	assert.equal(check(), undefined)
	for (let i = 0; i < 240 && !check(); i++) update(run, 1 / 60)
	const encounter = check()
	assert.equal(encounter?.enemy, 'drone')
	assert.ok(encounter.distance <= 7.5)
	assert.ok(run.drones[0].attackIn > 1)
	seen.add('drone')
	assert.equal(check(), undefined)
})

test('after dismissal the player gets time to act before enemies or another card resume', () => {
	const { run, check } = scene()
	update(run, 1 / 90)
	const drone = run.drones[0]
	drone.position.set(0, 2, 7)
	drop(run, 'hound', 0)
	drop(run, 'sentinel', 1)
	const hound = run.hounds[0]
	const sentinel = run.sentinels[0]
	hound.state = 'chase'
	hound.position.set(1, 0, 8)
	sentinel.state = 'aim'
	sentinel.position.set(-1, 0, 5)
	const attackIn = drone.attackIn
	run.cooldown = 0.3
	run.enemiesPausedUntil = run.time + 0.6

	update(run, 0.55)
	assert.equal(run.cooldown, 0)
	assert.equal(check(), undefined)
	assert.equal(drone.attackIn, attackIn)
	assert.equal(hound.position.z, 8)
	assert.equal(hound.timer, 0)
	assert.equal(sentinel.timer, 0)

	update(run, 0.1)
	assert.ok(check())
	assert.ok(Math.abs(drone.attackIn - (attackIn - 0.05)) < 1e-8)
	assert.ok(hound.position.z > 8)
	assert.ok(Math.abs(sentinel.timer - 0.05) < 1e-8)
})

test('ground enemies must land and close to their own attack ranges', () => {
	for (const kind of ['hound', 'sentinel'] as const) {
		const { run, check } = scene()
		drop(run, kind, 0)
		const robot = run[`${kind}s`][0]
		robot.position.set(0, 0.25, 9)
		assert.equal(check(), undefined)
		if (robot.kind === 'hound') robot.state = 'chase'
		else robot.state = 'walk'
		robot.position.set(0, 0, 1)
		assert.equal(check(), undefined)
		robot.position.z = 5
		assert.equal(check()?.enemy, kind === 'sentinel' ? kind : undefined)
		robot.position.z = 8
		assert.equal(check()?.enemy, kind)
	}
})

test('a nearer hound behind a crate does not hide another visible candidate', () => {
	const { run, check } = scene()
	run.player.set(4, 1.66, 9)
	drop(run, 'hound', 0)
	drop(run, 'hound', 1)
	const [hidden, visible] = run.hounds
	hidden.state = visible.state = 'chase'
	hidden.position.set(4, 0, 4.9)
	visible.position.set(7.5, 0, 5.5)
	assert.equal(check()?.focus.x, visible.position.x)
	hidden.position.set(4, 0, 7.5)
	assert.equal(check()?.focus.x, hidden.position.x)
})

test('off-screen, rear and distant targets leave play uninterrupted', () => {
	const { run, check } = scene()
	update(run, 1 / 90)
	const drone = run.drones[0]
	drone.position.set(0, 2, 15)
	assert.equal(check(), undefined)
	drone.position.set(5, 2, 12)
	assert.equal(check(), undefined)
	drone.position.set(0, 2, 7)
	assert.equal(check()?.enemy, 'drone')
	run.health = 0
	assert.equal(check(), undefined)
	run.health = 100
	run.won = true
	assert.equal(check(), undefined)
})

test('zoom stays at the player’s eye, keeps the marker clear of the card and preserves aim', () => {
	const { run, camera, check } = scene()
	update(run, 1 / 90)
	camera.rotation.set(0.1, 0.2, 0)
	const aim = camera.quaternion.clone()
	for (const x of [-2, 2]) {
		run.drones[0].position.set(x, 2, 7)
		const encounter = check()
		assert.ok(encounter)
		for (const progress of [0, 0.5, 1]) {
			const view = encounterCamera(encounter, camera, progress)
			assert.deepEqual(view.position, run.player)
			assert.ok(view.fov <= camera.fov)
			if (progress === 1) {
				view.updateMatrixWorld()
				const screen = encounter.focus.clone().project(view)
				assert.ok(screen.x > 0 && screen.x < 0.5)
				assert.ok(Math.abs(screen.y) < 0.35)
			}
		}
	}
	assert.ok(camera.quaternion.equals(aim))
	assert.equal(camera.fov, 72)
})
