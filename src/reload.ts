import * as T from 'three'
import { makeGlove } from './glove.ts'
import type { makeShotgun } from './shotgun.ts'
import { LOAD_TIME, type Run } from './simulation.ts'

const { smoothstep, lerp } = T.MathUtils
const PORT = new T.Vector3(0, -0.071, -0.022)
const SEATED = new T.Vector3(-0.007, -0.053, -0.134)
const IDENTITY = new T.Quaternion()
const FORWARD = new T.Vector3(0, 0, 1)

/** Pose the support arm after applying the base aim, recoil and pump transforms. */
export function makeReload({
	gun,
	pump,
	carrier,
	shells,
}: ReturnType<typeof makeShotgun>) {
	const { hand, sleeve, fingers } = makeGlove()
	const round = shells[0].clone()
	gun.add(hand, sleeve, round)
	const grip = new T.Vector3()
	const thumb = new T.Vector3()
	const elbow = new T.Vector3()
	const wrist = new T.Vector3()
	const inverse = new T.Quaternion()
	const rotation = new T.Euler()
	const orientation = new T.Quaternion()
	let lastTime = 0
	let previousReload = 0
	let first = true
	let sourceIndex = -1
	let raised = 0
	let reach = 0
	let pinch = 0
	let curl = 0
	let recovery = 0

	// t spans one shell. Finish each stroke in the starting pose of the next.
	function loadShell(t: number) {
		const rack = shells[sourceIndex]
		const pickup = rack ? 0.28 : 0.31
		const take = smoothstep(t, 0, pickup)
		const arc = Math.sin(take * Math.PI)
		const turn = smoothstep(t, 0.42, 0.65)
		const align = rack ? smoothstep(t, 0.5, 0.75) : smoothstep(t, pickup, 0.68)
		const seat = smoothstep(t, 0.74, 0.98)
		const withdraw = first ? 0 : 1 - take
		reach = first ? take : 1

		if (rack) {
			if (t >= pickup) rack.visible = false
			round.position.copy(rack.position)
			round.position.y -= 0.108 * smoothstep(t, pickup, 0.45)
			round.position.y -= 0.06 * Math.sin(turn * Math.PI)
			round.rotation.set((turn * Math.PI) / 2, rack.rotation.y * (1 - turn), 0)
		} else {
			// Spare rounds beyond the five loops come from below the frame.
			round.position.set(0.183, -0.19, 0.09)
			round.rotation.set(Math.PI / 2, -0.52 * (1 - align), 0)
		}
		round.visible = t >= pickup && t < 0.98
		round.position.lerp(PORT, align)
		round.position.y += 0.039 * smoothstep(t, 0.7, 0.88)
		round.position.z -= 0.121 * seat
		carrier.rotation.x =
			0.247 * smoothstep(t, 0.69, 0.87) * (1 - smoothstep(t, 0.96, 1))

		// Slide from the crimp to the brass as the shell turns into the port.
		thumb.copy(round.position)
		thumb.x += lerp(-0.013, -0.007, rack ? turn : 1)
		thumb.y += lerp(-0.093, -0.021, rack ? turn : 1)
		thumb.z += 0.009
		thumb.lerpVectors(first ? grip : SEATED, thumb, take)
		thumb.y -= arc * 0.12
		thumb.x += arc * 0.012
		rotation.set(
			0.15 + 0.22 * (align + withdraw),
			-0.91 + 0.14 * (turn + withdraw),
			-0.4 + 0.32 * (seat + withdraw) + 0.14 * arc,
		)
		orientation.setFromEuler(rotation).premultiply(inverse)
		orientation.slerp(IDENTITY, 1 - reach)
		pinch = reach * (1 - arc * 0.68) * (1 - (seat + withdraw) * 0.74)
		curl = reach - arc
	}

	function pose(run: Run, dt: number) {
		if (run.time < lastTime) {
			previousReload = recovery = 0
		}
		lastTime = run.time
		const active = run.reload > 0
		const t = active ? 1 - run.reload / LOAD_TIME : 0
		if (active) {
			// Keep the same round in hand if the player picks up ammo mid-stroke.
			if (!previousReload || run.reload > previousReload) {
				first = !previousReload
				sourceIndex = run.reserve - 1
			}
			raised = first ? smoothstep(t, 0, 0.45) : 1
			recovery = 1
		} else {
			// A shot can interrupt any pose. Regrip before the pump starts moving.
			recovery = Math.max(0, recovery - dt * (run.cooldown ? 7 : 4.7))
		}
		previousReload = run.reload
		const blend = smoothstep(recovery, 0, 1)
		const roll = raised * blend
		const effort = Math.sin(Math.PI * t) * roll
		const pressure = smoothstep(t, 0.77, 0.93) * (1 - smoothstep(t, 0.93, 1))
		gun.position.x += 0.041 * roll
		gun.position.y += 0.054 * roll - 0.007 * pressure + 0.006 * effort
		gun.position.z -= 0.098 * roll + 0.009 * pressure
		gun.rotation.x += 0.115 * roll - 0.016 * pressure
		gun.rotation.y += 0.5 * roll - 0.017 * effort
		gun.rotation.z -= 1.69 * roll + 0.035 * pressure - 0.048 * effort

		inverse.copy(gun.quaternion).invert()
		grip.set(-0.066, 0.004, -0.506 + pump.position.z)
		shells.forEach((shell, i) => (shell.visible = i < run.reserve))
		if (active) loadShell(t)
		else {
			round.visible = false
			carrier.rotation.x = 0
		}
		const arc = reach * Math.sin(Math.PI * blend)
		hand.position.lerpVectors(grip, thumb, blend)
		hand.position.y -= 0.104 * arc
		hand.position.x += 0.04 * arc
		hand.quaternion.identity().slerp(orientation, blend)
		for (const [i, { finger, tip }] of fingers.entries()) {
			finger.rotation.x = -(0.52 - i * 0.11) * pinch * blend
			finger.rotation.z = (1.14 - i * 0.145) * pinch * blend
			tip.rotation.z =
				1.36 + i * 0.06 + (curl * blend - arc) * (0.39 + 0.08 * i)
		}
		// Follow the moving wrist but keep the elbow below the camera.
		wrist
			.set(-0.05, -0.139, 0.207)
			.applyQuaternion(hand.quaternion)
			.add(hand.position)
		sleeve.position.copy(wrist)
		wrist.applyQuaternion(gun.quaternion).add(gun.position)
		elbow.set(-0.365, -0.505, -0.243).sub(wrist).normalize()
		sleeve.quaternion.setFromUnitVectors(FORWARD, elbow).premultiply(inverse)
	}
	return pose
}
