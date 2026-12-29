import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { OBSTACLES } from '../src/arena.ts'
import { drop } from '../src/ground.ts'
import { REST, reloadCues, reloadPose } from '../src/handling.ts'
import {
	RIFLES,
	WEAPONS,
	availableRifles,
	equip,
	fire,
	nearbyRifle,
	reload,
	reloadTime,
	rifleSpread,
	startRun,
	takeRifle,
	update,
} from '../src/simulation.ts'

const forward = new Vector3(0, 0, -1)

/** A run with power restored, so that every rifle is unlocked. */
function poweredRun() {
	const run = startRun('Normal')
	run.powered.fill(true)
	return run
}

test('each restored switch unlocks one rifle, starting with none', () => {
	const run = startRun('Normal')
	const names = () => availableRifles(run).map(({ weapon }) => weapon)
	assert.deepEqual(names(), [])
	for (const { position } of RIFLES) {
		run.player.copy(position)
		assert.equal(takeRifle(run), false)
	}
	run.powered[1] = true
	assert.deepEqual(names(), ['m4'])
	run.powered[0] = true
	assert.deepEqual(names(), ['m4', 'ak47'])
})

for (const { weapon, position } of RIFLES) {
	test(
		weapon + ' must be collected from a reachable crate once per run',
		() => {
			const run = poweredRun()
			assert.equal(equip(run, weapon), false)
			assert.equal(takeRifle(run), false)
			run.player.copy(position).setY(1.66)
			run.player.z += 1.5
			assert.ok(
				OBSTACLES.every(
					(box) => box.distanceToPoint(run.player.clone().setY(1)) > 0.37,
				),
			)
			assert.equal(nearbyRifle(run)?.weapon, weapon)
			assert.ok(takeRifle(run))
			assert.equal(run.weapon, weapon)
			assert.equal(nearbyRifle(run), undefined)
			assert.equal(takeRifle(run), false)
			assert.equal(startRun('Normal').ammo[weapon].owned, false)
		},
	)

	test(
		weapon + ' fires one round per cycle and reloads only missing rounds',
		() => {
			const run = poweredRun()
			run.player.copy(position)
			takeRifle(run)
			update(run, 0.3)
			const ammo = run.ammo[weapon]
			assert.equal(ammo.loaded, 30)
			assert.equal(fire(run, forward, true)?.length, 1)
			assert.equal(fire(run, forward, true), undefined)
			update(run, WEAPONS[weapon].interval)
			assert.ok(fire(run, forward, true))
			assert.equal(ammo.loaded, 28)
			reload(run)
			update(run, 0.2)
			assert.equal(fire(run, forward, true), undefined)
			assert.ok(equip(run, 'shotgun'))
			assert.equal(run.reload, 0)
			assert.equal(ammo.loaded, 28)
			assert.ok(equip(run, weapon))
			update(run, 0.3)
			assert.ok(reload(run))
			update(run, WEAPONS[weapon].loadTime)
			assert.equal(ammo.loaded, 30)
			assert.equal(ammo.reserve, 28)
			assert.equal(run.ammo.shotgun.loaded, 5)
			// Emptying the rifle adds the time to work its action.
			ammo.loaded = 0
			assert.ok(reload(run))
			update(run, WEAPONS[weapon].loadTime)
			assert.equal(ammo.loaded, 0)
			update(run, WEAPONS[weapon].rackTime + 0.01)
			assert.equal(ammo.loaded, 28)
			assert.equal(ammo.reserve, 0)
			assert.equal(reload(run), false)
		},
	)
}

test('rifle rounds stop at cover and hit only the first exposed robot', () => {
	for (const { weapon, position } of RIFLES) {
		const run = poweredRun()
		run.player.copy(position)
		takeRifle(run)
		run.spawnIn = 999
		update(run, 0.3)
		run.player.set(-6, 1.66, 12)
		drop(run, 'sentinel', 0)
		drop(run, 'sentinel', 1)
		const [near, far] = run.sentinels
		near.position.set(-6, 0, 6)
		far.position.set(-6, 0, 3)
		const initial = near.health
		const aim = new Vector3(0, -0.3, -6).normalize()
		fire(run, aim, true)
		assert.equal(near.health, initial)
		update(run, WEAPONS[weapon].interval)
		run.player.x = near.position.x = far.position.x = 0
		fire(run, aim, true)
		assert.equal(near.health, initial - WEAPONS[weapon].damage)
		assert.equal(far.health, initial)
	}
})

for (const { weapon, position } of RIFLES) {
	test(weapon + ' deals less damage than the shotgun, even held down', () => {
		const { shotgun, [weapon]: rifle } = WEAPONS
		// Plating caps a shell at 13 on the body. Compare against that worst case.
		assert.ok(rifle.damage / rifle.interval < 13 / shotgun.interval)
		assert.ok(rifle.damage < 6, 'only a shell can stagger a sentinel')
	})

	test(weapon + ' needs several hits to bring down a drone', () => {
		const run = poweredRun()
		run.player.copy(position)
		takeRifle(run)
		update(run, 0.3)
		run.player.set(0, 1.66, 13)
		const [drone] = run.drones
		let rounds = 0
		while (run.drones.length && rounds < 10) {
			drone.position.set(0, 1.66, 8)
			run.cooldown = 0
			assert.ok(fire(run, forward, true)?.[0].hit)
			rounds++
		}
		assert.equal(rounds, weapon === 'm4' ? 4 : 3)
		assert.deepEqual([run.kills, run.hits], [1, rounds])
	})

	test(weapon + ' reload moves smoothly and ends where it began', () => {
		for (const empty of [false, true]) {
			const run = startRun('Normal')
			run.weapon = weapon
			run.ammo[weapon].loaded = empty ? 0 : 12
			const end = reloadTime(run)
			const cues = Object.values(reloadCues(weapon, empty))
			assert.equal(cues.length, empty ? 3 : 2)
			assert.deepEqual(
				cues,
				cues.toSorted((a, b) => a - b),
			)
			assert.ok(cues.every((cue) => cue > 0 && cue < end))
			const level = [0, 0, 0, 0, 0, 0]
			const near = (pose: readonly number[], target: readonly number[]) =>
				pose.every((value, i) => Math.abs(value - target[i]) < 0.002)
			for (const time of [0, end]) {
				const pose = reloadPose(weapon, time, empty)
				assert.ok(near(pose.gun, level) && near(pose.mag, level))
				assert.ok(near(pose.hand, REST))
				assert.equal(pose.bolt, 0)
			}
			let before = reloadPose(weapon, 0, empty)
			let lowest = 0
			for (let time = 0.005; time < end; time += 0.005) {
				const pose = reloadPose(weapon, time, empty)
				for (const part of ['gun', 'mag', 'hand'] as const)
					pose[part].forEach((value, i) => {
						const speed = Math.abs(value - before[part][i]) / 0.005
						assert.ok(speed < (i < 3 ? 6 : 18), part + ' jumps at ' + time)
					})
				lowest = Math.min(lowest, pose.mag[1])
				before = pose
			}
			assert.ok(lowest < -0.5, 'the old magazine leaves the view')
		}
	})
}

for (const { weapon, position } of RIFLES) {
	test(weapon + ' rewards aimed bursts over holding the trigger', () => {
		const run = poweredRun()
		run.player.copy(position)
		takeRifle(run)
		run.lastPosition.copy(run.player)
		update(run, 0.3)
		const first = rifleSpread(run, true)
		assert.ok(first < 0.005)
		assert.ok(rifleSpread(run, false) > 4 * first)
		run.velocity.set(4, 0, 0)
		assert.ok(rifleSpread(run, true) > 2 * first)
		run.velocity.set(0, 0, 0)
		for (let i = 0; i < 12; i++) {
			assert.ok(fire(run, forward, true))
			update(run, WEAPONS[weapon].interval)
		}
		assert.ok(rifleSpread(run, true) > 5 * first)
		update(run, 0.2)
		update(run, 0.4)
		assert.equal(rifleSpread(run, true), first)
	})
}
