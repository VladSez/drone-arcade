import { MathUtils, PerspectiveCamera, Ray, type Vector3 } from 'three'
import { coverHit } from './arena.ts'
import type { Enemy, Robot } from './ground.ts'
import type { Drone, Run } from './simulation.ts'

// Range and the vertical span of the close-up are in metres.
export const ENCOUNTERS = {
	drone: {
		range: 7.5,
		span: 3.6,
		marker: 'Dive warning',
		dodge: 'Change course when the eye flares.',
		attack: 'One hit anywhere destroys it.',
	},
	hound: {
		range: 5.5,
		span: 2.8,
		marker: 'Weak spot',
		dodge: 'Sidestep as it leaps.',
		attack: 'Aim for the head. Leg hits slow it.',
	},
	sentinel: {
		range: 10,
		span: 4.2,
		marker: 'Weak spot',
		dodge: 'Sidestep when the laser locks.',
		attack: 'One close headshot takes it down.',
	},
} as const

export type Encounter = {
	enemy: Enemy
	focus: Vector3
	distance: number
}

const MOVEMENT_KEYS = new Set([
	'KeyW',
	'KeyA',
	'KeyS',
	'KeyD',
	'ShiftLeft',
	'ShiftRight',
	'ArrowUp',
	'ArrowDown',
	'ArrowLeft',
	'ArrowRight',
])

/** Keyup still runs during the freeze, so only controls held at dismissal carry over. */
export function encounterKeyDown(
	keys: Set<string>,
	{ code, repeat }: Pick<KeyboardEvent, 'code' | 'repeat'>,
) {
	if (repeat) return
	if (code === 'Space') return 'dismiss'
	if (MOVEMENT_KEYS.has(code)) keys.add(code)
}

/** Pick the nearest new threat whose eye or head is visible through the player's lens. */
export function firstEncounter(
	run: Run,
	seen: ReadonlySet<Enemy>,
	camera: PerspectiveCamera,
	focusPoint: (subject: Drone | Robot) => Vector3,
) {
	if (!run.health || run.won || run.time < run.enemiesPausedUntil) return
	let nearest: Encounter | undefined
	for (const subject of [...run.drones, ...run.hounds, ...run.sentinels]) {
		const enemy = 'kind' in subject ? subject.kind : 'drone'
		if (seen.has(enemy)) continue
		if (
			'state' in subject &&
			(subject.state === 'drop' || subject.state === 'land')
		)
			continue
		const distance = run.player.distanceTo(subject.position)
		if (
			distance > ENCOUNTERS[enemy].range ||
			(nearest && distance >= nearest.distance)
		)
			continue

		const focus = focusPoint(subject)
		const screen = focus.clone().project(camera)
		if (
			screen.z < -1 ||
			screen.z > 1 ||
			Math.abs(screen.x) > 0.88 ||
			Math.abs(screen.y) > 0.88
		)
			continue
		const ray = new Ray(
			camera.position,
			focus.clone().sub(camera.position).normalize(),
		)
		if (coverHit(ray, run).distance < camera.position.distanceTo(focus))
			continue
		nearest = { enemy, focus, distance }
	}
	return nearest
}

/** Stay at the player's eye and tighten the lens, leaving space beside the target for the card. */
export function encounterCamera(
	{ enemy, focus }: Encounter,
	player: PerspectiveCamera,
	progress: number,
) {
	const { aspect } = player
	const narrow = aspect <= 1
	const span =
		ENCOUNTERS[enemy].span *
		(narrow ? Math.max(1.45, 0.85 / aspect) : Math.max(1, 1.4 / aspect))
	const distance = player.position.distanceTo(focus)
	const fov = MathUtils.radToDeg(2 * Math.atan(span / (2 * distance)))
	const t = MathUtils.smootherstep(progress, 0, 1)
	const camera = new PerspectiveCamera(
		MathUtils.lerp(player.fov, MathUtils.clamp(fov, 24, player.fov), t),
		aspect,
		player.near,
		player.far,
	)
	camera.position.copy(player.position)
	camera.lookAt(focus)
	camera.quaternion.slerp(player.quaternion, 1 - t)
	const up = enemy === 'sentinel' ? 0.24 : 0.06
	camera.setViewOffset(
		aspect,
		1,
		narrow ? 0 : -0.105 * aspect * t,
		(narrow ? 0.24 : up) * t,
		aspect,
		1,
	)
	return camera
}
