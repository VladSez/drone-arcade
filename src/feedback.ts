import { Vector3 } from 'three'
import {
	burst,
	charge,
	dive,
	explosion,
	footfall,
	gunshot,
	landing,
	leap,
	play,
	ricochet,
	shotgun,
	snap,
	snarl,
	spool,
	tone,
} from './audio.ts'
import { HOUND_SCALE, SENTINEL_SCALE } from './ground.ts'
import type { makeView } from './render.ts'
import { type Drone, type Run, fire, movePlayer } from './simulation.ts'

type View = Awaited<ReturnType<typeof makeView>>

/** Turns what happens in a run into sound, dust, blood and light. */
export function makeFeedback(view: View) {
	const { camera, explode, rifle, scatter, thud, wound } = view
	const direction = new Vector3()

	/** Play the events queued by the simulation. */
	function react(run: Run) {
		for (const { type, robot, from, end, hit } of run.events.splice(0)) {
			const { position, kind } = robot
			const heavy = kind === 'sentinel'
			const middle = position.clone()
			middle.y += heavy ? 1.3 * SENTINEL_SCALE : 0.5 * HOUND_SCALE
			if (type === 'land') {
				landing(heavy, middle)
				thud(position, heavy ? 1 : 0.45)
			}
			if (type === 'step') {
				footfall(heavy, middle)
				if (heavy) thud(position, 0.09)
			}
			if (type === 'crouch') snarl(middle)
			if (type === 'leap') leap(middle)
			if (type === 'bite') {
				snap()
				wound(middle)
			}
			if (type === 'aim') charge(middle)
			if (type === 'shot' && from && end) {
				gunshot(middle)
				if (!hit) play('bullet-miss', 0.7, { delay: 0.03 })
				rifle(from, end, Boolean(hit))
				if (hit) wound(from)
			}
			if (type === 'down') {
				explode(robot.impact?.point ?? middle, undefined, heavy ? 0.28 : 0.34)
				explosion(middle, heavy ? 0.75 : 0.6)
				if (heavy)
					play('sentinel-down', 1, { at: middle, rolloff: 0.12, delay: 0.15 })
			}
		}
	}

	/** Fire where the camera points. Returns nothing while the gun cannot fire. */
	function shoot(run: Run, aiming: boolean, report = shotgun) {
		const reserve = run.reserve
		const targets = [...run.drones]
		const impacts = fire(run, camera.getWorldDirection(direction), aiming)
		if (!impacts) return
		if (run.reserve > reserve) tone(680, 1240, 0.24, 0.16, 0.38)
		report()
		for (const { position, hit, robot, box, piece } of impacts)
			if (!box && !piece?.wood) scatter(position, hit ? 5 : robot ? 9 : 4)
		if (impacts.some(({ box, piece }) => box || piece?.wood)) {
			burst(3500, 0.14, 0.65, 0.04)
			burst(720, 0.34, 0.72, 0.07)
			burst(2400, 0.09, 0.31, 0.14)
		}
		const wreckHit = impacts.find(({ piece }) => piece && !piece.wood)
		if (wreckHit) ricochet(wreckHit.position)
		const struck = new Set(impacts.flatMap(({ robot }) => robot ?? []))
		for (const robot of struck) if (robot.health > 0) ricochet(robot.position)
		react(run)
		const downed = targets.filter((drone) => !run.drones.includes(drone))
		for (const drone of downed) {
			explode(drone.position, drone.dive)
			explosion(drone.position)
		}
		return { impacts, hit: struck.size + downed.length > 0 }
	}

	/** Warn about dives and blow up the drones a step has ended. */
	function followDrones(run: Run, before: Drone[], health: number) {
		for (const drone of before) {
			if (drone.dive && drone.cue !== 'launch') {
				drone.cue = 'launch'
				dive(drone.position)
			} else if (drone.attackIn <= 1 && !drone.cue) {
				drone.cue = 'warning'
				spool(drone.position)
			}
			if (!run.drones.includes(drone)) {
				const distance = drone.position.distanceTo(run.player)
				if (run.health < health && distance < 1) wound(drone.position)
				explode(drone.position, drone.dive)
				explosion(drone.position)
			}
		}
	}

	/** Loose parts knocking against the depot. */
	function clatter(run: Run, knock: ReturnType<View['draw']>) {
		if (!knock) return
		const { position, wood, strength } = knock
		if (wood) {
			const near = strength / (1 + 0.25 * position.distanceTo(run.player))
			burst(1150, 0.12, near * 0.55)
			return
		}
		play('metal-hit', strength * 0.42, {
			at: position,
			rolloff: 0.25,
			cutoff: 3800,
			wet: 0.3,
		})
	}
	return { clatter, followDrones, react, shoot }
}

/** Walk with audible footsteps. Returns the new stride, which sways the view. */
export function walkPlayer(
	run: Run,
	delta: Vector3,
	stride: number,
	dt: number,
) {
	const previous = run.player.clone()
	movePlayer(run, delta)
	const distance = run.player.distanceTo(previous)
	// People lengthen their stride to go faster more than they quicken it:
	// about 2 steps a second while aiming, 2.4 at a walk, 3.2 at a sprint.
	const pace = distance / dt
	const cadence = pace > 0.2 && !run.airborne ? 1.25 + 0.31 * pace : 0
	const next = stride + Math.PI * cadence * dt
	// The camera is lowest a quarter step before each multiple of pi.
	if (
		Math.floor(next / Math.PI + 0.25) !== Math.floor(stride / Math.PI + 0.25)
	) {
		const effort = (0.5 + pace * 0.08) * (0.85 + Math.random() * 0.3)
		if (!play('player-step', 0.3 * effort, { cutoff: 3200, wet: 0.1 }))
			burst(390, 0.19, 0.3 * effort)
	}
	return next
}
/** The push off the ground. */
export function jumpSound() {
	if (!play('player-step', 0.24, { cutoff: 2400, wet: 0.1 }))
		burst(520, 0.12, 0.2)
}
export function landSound() {
	if (!play('player-step', 0.55, { cutoff: 3600, wet: 0.1 }))
		burst(300, 0.2, 0.4)
	tone(92, 46, 0.13, 0.16)
}
