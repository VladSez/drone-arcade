import { prepare, type Cut } from './shatter.ts'
import * as T from 'three'
import { box, combine, cylinder, glow, line, ring } from './models.ts'
import {
	COPPER,
	ENAMEL,
	FRAME,
	GRAPHITE,
	ORANGE,
	RED,
	SLEEVE,
} from './drone.ts'
import { bearing, bend, piston, rod } from './linkage.ts'
import { type Hound, HOUND_SCALE, limping, stretch } from './ground.ts'

const UPPER = 0.27
const LOWER = 0.29
const HIP = { x: 0.175, y: -0.02, z: 0.3 }

function part(build: (group: T.Group) => void) {
	const group = new T.Group()
	build(group)
	combine(group, true)
	return group
}

function chassis() {
	return part((g) => {
		box(g, GRAPHITE, 0, 0, 0, 0.2, 0.15, 0.74, 0.035)
		box(g, SLEEVE, 0, -0.075, 0.02, 0.15, 0.06, 0.56, 0.02)
		for (let i = 0; i < 5; i++)
			box(g, SLEEVE, 0, 0.082, -0.055 + i * 0.021, 0.16, 0.012, 0.01)
		for (const side of [-1, 1]) {
			box(g, FRAME, side * 0.105, -0.005, 0, 0.014, 0.05, 0.64, 0.006)
			for (let i = 0; i < 6; i++)
				cylinder(
					g,
					GRAPHITE,
					side * 0.115,
					-0.005,
					-0.27 + i * 0.108,
					0.009,
					0.012,
					6,
				).rotation.z = Math.PI / 2
			piston(g, [side * 0.075, -0.1, -0.24], [side * 0.075, -0.08, 0.22], 0.017)
			line(
				g,
				COPPER,
				[
					[side * 0.1, 0.03, 0.31],
					[side * 0.135, -0.055, 0.1],
					[side * 0.13, -0.065, -0.12],
					[side * 0.1, 0.03, -0.31],
				],
				0.007,
			)
			line(
				g,
				SLEEVE,
				[
					[side * 0.09, 0.05, 0.28],
					[side * 0.145, -0.02, 0.05],
					[side * 0.14, -0.03, -0.1],
					[side * 0.09, 0.05, -0.3],
				],
				0.011,
			)
			for (const end of [-1, 1])
				bearing(g, side * 0.125, HIP.y, end * HIP.z, 0.075, 0.07)
		}
		// Rear antenna and battery latch.
		rod(g, SLEEVE, [0.05, 0.09, -0.3], [0.075, 0.34, -0.43], 0.0045, 8)
		cylinder(g, FRAME, 0.05, 0.105, -0.3, 0.013, 0.03, 10)
		box(g, FRAME, 0, 0.02, -0.375, 0.11, 0.07, 0.014, 0.005)
		box(g, RED, -0.035, 0.028, -0.384, 0.012, 0.012, 0.004)
	})
}

function thigh() {
	return part((g) => {
		bearing(g, 0, 0, 0, 0.068, 0.05)
		box(g, GRAPHITE, 0, -0.115, 0, 0.044, 0.2, 0.074, 0.014)
		box(g, ENAMEL, 0.004, -0.105, 0.004, 0.056, 0.13, 0.056, 0.014)
		box(g, ORANGE, 0.004, -0.16, 0.004, 0.058, 0.012, 0.058)
		piston(g, [0, -0.03, -0.055], [0, -0.23, -0.05], 0.0125)
		bearing(g, 0, -UPPER, 0, 0.046, 0.056)
		line(
			g,
			SLEEVE,
			[
				[0.02, -0.02, 0.045],
				[0.034, -0.13, 0.057],
				[0.02, -UPPER + 0.015, 0.04],
			],
			0.0065,
		)
	})
}

function shin() {
	return part((g) => {
		rod(g, FRAME, [0, -0.02, 0], [0, -LOWER + 0.035, 0], 0.0165)
		rod(g, GRAPHITE, [0, -0.03, 0], [0, -0.135, 0], 0.026)
		rod(g, COPPER, [0, -0.135, 0], [0, -0.146, 0], 0.027)
		piston(g, [0, -0.01, -0.036], [0, -0.2, -0.014], 0.0085)
		// A worn rubber foot grips the wet concrete.
		const foot = new T.Mesh(new T.SphereGeometry(0.036, 20, 14), SLEEVE)
		foot.position.y = -LOWER + 0.008
		foot.scale.set(0.9, 0.85, 1.15)
		g.add(foot)
		cylinder(g, FRAME, 0, -LOWER + 0.043, 0, 0.025, 0.018, 16)
	})
}

function skull() {
	return part((g) => {
		box(g, GRAPHITE, 0, 0.012, 0.09, 0.145, 0.105, 0.2, 0.03)
		box(g, SLEEVE, 0, 0.018, 0.187, 0.118, 0.066, 0.02, 0.008)
		for (const [r, d, material] of [
			[0.032, 0.03, GRAPHITE],
			[0.025, 0.036, FRAME],
			[0.02, 0.041, SLEEVE],
			[0.0135, 0.045, RED],
		] as const)
			cylinder(g, material, 0, 0.02, 0.185, r, d, 28).rotation.x = Math.PI / 2
		ring(g, COPPER, 0, 0.02, 0.204, 0.0285, 0.0025)
		for (const side of [-1, 1]) {
			// Secondary cameras and cheek guards.
			for (const [r, d, material] of [
				[0.0135, 0.026, FRAME],
				[0.01, 0.031, SLEEVE],
			] as const)
				cylinder(g, material, side * 0.045, 0.034, 0.185, r, d, 18).rotation.x =
					Math.PI / 2
			box(g, FRAME, side * 0.075, 0, 0.1, 0.012, 0.05, 0.17, 0.005)
			cylinder(
				g,
				FRAME,
				side * 0.074,
				-0.035,
				0.03,
				0.021,
				0.02,
				18,
			).rotation.z = Math.PI / 2
			piston(g, [side * 0.062, 0.02, 0.0], [side * 0.06, -0.03, 0.1], 0.007)
			// Upper cutters interleave with the lower jaw.
			for (let i = 0; i < 5; i++) {
				const tooth = new T.Mesh(new T.ConeGeometry(0.0078, 0.034, 4), FRAME)
				tooth.position.set(side * 0.05, -0.051, 0.095 + i * 0.024)
				tooth.rotation.x = Math.PI
				g.add(tooth)
			}
		}
		for (let i = -1; i <= 1; i++) {
			const tooth = new T.Mesh(new T.ConeGeometry(0.0082, 0.037, 4), FRAME)
			tooth.position.set(i * 0.025, -0.051, 0.197)
			tooth.rotation.x = Math.PI
			g.add(tooth)
		}
	})
}

function jaw() {
	return part((g) => {
		for (const side of [-1, 1]) {
			box(g, GRAPHITE, side * 0.052, -0.017, 0.085, 0.016, 0.027, 0.18, 0.006)
			for (let i = 0; i < 5; i++) {
				const tooth = new T.Mesh(new T.ConeGeometry(0.0072, 0.03, 4), FRAME)
				tooth.position.set(side * 0.045, 0.009, 0.083 + i * 0.022)
				g.add(tooth)
			}
		}
		box(g, GRAPHITE, 0, -0.02, 0.167, 0.115, 0.026, 0.022, 0.008)
		box(g, FRAME, 0, -0.028, 0.095, 0.075, 0.008, 0.11, 0.003)
	})
}

function neck() {
	return part((g) => {
		rod(g, GRAPHITE, [0, -0.01, -0.03], [0, 0.085, 0.115], 0.034)
		for (let i = 0; i < 4; i++) {
			const t = 0.12 + i * 0.2
			rod(
				g,
				i % 2 ? COPPER : FRAME,
				[0, -0.01 + 0.095 * t, -0.03 + 0.145 * t],
				[0, 0.003 + 0.095 * t, -0.01 + 0.145 * t],
				0.039,
			)
		}
		for (const side of [-1, 1]) {
			piston(g, [side * 0.06, -0.04, -0.02], [side * 0.05, 0.06, 0.12], 0.0115)
			line(
				g,
				SLEEVE,
				[
					[side * 0.04, 0.03, -0.06],
					[side * 0.07, 0.085, 0.02],
					[side * 0.045, 0.085, 0.12],
				],
				0.008,
			)
		}
	})
}

const SHELL = part((g) => {
	// Two chipped shells leave the machinery between the hips exposed.
	box(g, ENAMEL, 0, 0.078, 0.175, 0.228, 0.056, 0.31, 0.025).rotation.x = -0.05
	box(g, ENAMEL, 0, 0.076, -0.215, 0.218, 0.052, 0.27, 0.024).rotation.x = 0.07
	box(g, ORANGE, 0, 0.108, 0.17, 0.042, 0.006, 0.27).rotation.x = -0.05
	box(g, ORANGE, 0, 0.105, -0.215, 0.042, 0.006, 0.23).rotation.x = 0.07
})
const BROW = part((g) => {
	box(g, ENAMEL, 0, 0.066, 0.075, 0.152, 0.034, 0.19, 0.016).rotation.x = 0.09
	box(g, ORANGE, 0, 0.0865, 0.075, 0.03, 0.005, 0.15).rotation.x = 0.09
})
const CHASSIS = chassis()
const THIGH = thigh()
const SHIN = shin()
const SKULL = skull()
const JAW = jaw()
const NECK = neck()
/** The body tears behind the shoulders and ahead of the hips. */
const CUT: Cut = {
	sections: 3,
	at: ({ z }) => (z > 0.12 ? 2 : z > -0.12 ? 1 : 0),
}
prepare(CHASSIS, CUT)
prepare(SHELL, CUT)
const target = new T.Vector3()
const pole = new T.Vector3()

export function makeHound() {
	const root = new T.Group()
	root.rotation.order = 'YXZ'
	root.scale.setScalar(HOUND_SCALE)
	const body = new T.Group()
	body.rotation.order = 'YXZ'
	const shell = SHELL.clone()
	body.add(CHASSIS.clone(), shell)
	root.add(body)
	const collar = NECK.clone()
	collar.position.set(0, 0.03, 0.36)
	const head = SKULL.clone()
	head.position.set(0, 0.095, 0.12)
	const mouth = JAW.clone()
	mouth.position.set(0, -0.035, 0.03)
	const eye = glow(head, 0xff2307, 0.2, 0, 0.02, 0.215)
	const flare = glow(head, 0xff2700, 0.5, 0, 0.02, 0.22)
	flare.scale.y = 0.018
	const brow = BROW.clone()
	head.add(mouth, brow)
	collar.add(head)
	body.add(collar)
	const legs = [
		{ side: 1, end: 1, phase: 0 },
		{ side: -1, end: 1, phase: 0.16 },
		{ side: 1, end: -1, phase: 0.52 },
		{ side: -1, end: -1, phase: 0.68 },
	].map((leg) => {
		const upper = THIGH.clone()
		const lower = SHIN.clone()
		upper.position.set(leg.side * HIP.x, HIP.y, leg.end * HIP.z)
		lower.position.y = -UPPER
		upper.add(lower)
		body.add(upper)
		return { ...leg, upper, lower, foot: new T.Vector3() }
	})
	const pose = { height: 0.5, pitch: 0, roll: 0, jaw: 0, look: 0 }

	function update(hound: Hound, dt: number, time: number) {
		const { state, timer, travel } = hound
		const pace = Math.min(1, hound.speed / 4.2)
		const cycle = travel / (1.45 * HOUND_SCALE)
		const longer = stretch(hound.speed)
		const bound = Math.sin(cycle * Math.PI * 2)

		const goal = { height: 0.5, pitch: 0, roll: 0, jaw: 0.1, look: 0 }
		if (state === 'chase' || state === 'recover') {
			goal.height = 0.475 + pace * 0.035 * bound
			goal.pitch = pace * 0.085 * Math.cos(cycle * Math.PI * 2)
			goal.look = -0.08
		}
		if (state === 'drop') goal.height = 0.53
		if (state === 'recover' && timer < 0.24) goal.height = 0.3
		if (state === 'crouch') {
			goal.height = 0.31
			goal.pitch = 0.13
			goal.jaw = 0.42
			goal.look = -0.2
		}
		if (state === 'leap') {
			goal.height = 0.47
			goal.pitch = -0.42 + timer * 1.35
			goal.jaw = timer < 0.36 ? 0.72 : 0.05
			goal.look = -0.12
		}
		if (limping(hound)) {
			const left = hound.broken.has('leftLeg') || hound.broken.has('leftRear')
			goal.roll = (left ? -1 : 1) * (0.13 + bound * 0.09)
			goal.height -= 0.045
		}
		const rate = state === 'leap' ? 20 : 15
		for (const key of ['height', 'pitch', 'roll', 'jaw', 'look'] as const)
			pose[key] = T.MathUtils.damp(pose[key], goal[key], rate, dt)

		root.position.copy(hound.position)

		root.rotation.y = hound.yaw
		body.position.y = pose.height
		body.rotation.set(pose.pitch, 0, pose.roll)
		const jitter = Math.sin(time * 41 + hound.flank) * 0.006
		head.rotation.set(pose.look - pose.pitch * 0.6 + jitter, jitter * 2, 0)
		mouth.rotation.x = pose.jaw

		const alert = state === 'crouch' || state === 'leap'
		eye.scale.setScalar(alert ? 0.32 + 0.06 * Math.sin(time * 40) : 0.2)
		flare.scale.x = alert ? 0.8 : 0.4

		for (const { upper, lower, side, end, phase, foot } of legs) {
			const p = T.MathUtils.euclideanModulo(cycle + phase, 1)
			// A gallop covers more ground in the air, so feet touch down for less.
			const stance = 0.42 / longer
			const stride = 1.45 * 0.42 * pace
			let z = end * HIP.z + (end > 0 ? 0.03 : -0.05)
			let y = 0.03
			if (state === 'drop' || state === 'leap') {
				const reachOut =
					state === 'leap' ? T.MathUtils.smoothstep(timer, 0, 0.14) : 0.3
				z += end * 0.27 * reachOut
				y = state === 'leap' ? 0.17 - end * 0.06 : 0.02
				if (state === 'drop') y = 0.05 + 0.03 * Math.sin(time * 9 + phase * 6)
			} else {
				if (p < stance) z += (0.5 - p / stance) * stride
				else {
					const swing = (p - stance) / (1 - stance)
					z += (T.MathUtils.smoothstep(swing, 0, 1) - 0.5) * stride
					y += Math.sin(swing * Math.PI) * 0.15 * pace
				}
			}
			foot.set(side * (HIP.x + 0.02), y, z)
			target.copy(foot)
			target.y -= pose.height
			target.applyAxisAngle(pole.set(1, 0, 0), -pose.pitch)
			target.applyAxisAngle(pole.set(0, 0, 1), -pose.roll)
			bend(upper, lower, target, UPPER, LOWER, pole.set(0, 0, end > 0 ? -1 : 1))
		}
	}
	const armor = { chest: shell, head: brow }
	const limbs = {
		head: { upper: collar },
		leftLeg: legs[0],
		rightLeg: legs[1],
		leftRear: legs[2],
		rightRear: legs[3],
	}
	return { root, update, armor, limbs, head, cut: CUT }
}
