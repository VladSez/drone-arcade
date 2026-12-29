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
import { bearing, bend, level, piston, rod } from './linkage.ts'
import { bluedMetal } from './materials.ts'
import { MUZZLE_HEIGHT, type Sentinel } from './ground.ts'

const THIGH = 0.45
const SHIN = 0.43
const ANKLE = 0.085
const ARM = 0.29
const FOREARM = 0.27
const HIP = { x: 0.135, y: -0.035 }
const SHOULDER = { x: 0.278, y: 0.445 }

// Lighter than the drones' housings, so the open frame reads against dark walls.
const STEEL = bluedMetal(0x828b8d, 0.34)
const BRIGHT = bluedMetal(0xcdd2d0, 0.28)

/** Build at skeletal proportions, then thicken around the bone. */
function part(build: (group: T.Group) => void, width = 1, depth = width) {
	const group = new T.Group()
	build(group)
	combine(group, true)
	for (const child of group.children)
		if (child instanceof T.Mesh) child.geometry.scale(width, 1, depth)
	return group
}

function pelvis() {
	return part(
		(g) => {
			box(g, STEEL, 0, 0, 0, 0.15, 0.1, 0.125, 0.026)
			box(g, BRIGHT, 0, 0.045, 0.012, 0.2, 0.026, 0.095, 0.01)
			box(g, SLEEVE, 0, -0.06, 0.004, 0.075, 0.075, 0.085, 0.018)
			for (const side of [-1, 1]) {
				// Swept hip plates follow the outline of an iliac bone.
				const wing = box(
					g,
					STEEL,
					side * 0.105,
					0.045,
					-0.012,
					0.026,
					0.125,
					0.135,
					0.011,
				)
				wing.rotation.z = -side * 0.42
				bearing(g, side * HIP.x, HIP.y, 0, 0.056, 0.055)
				piston(
					g,
					[side * 0.05, -0.07, -0.05],
					[side * 0.075, 0.075, -0.062],
					0.0125,
				)
			}
			cylinder(g, COPPER, 0, 0.066, -0.005, 0.043, 0.018, 28)
		},
		1.28,
		1.3,
	)
}

function thigh() {
	return part(
		(g) => {
			rod(g, BRIGHT, [0, -0.02, 0], [0, -THIGH + 0.03, 0], 0.019)
			rod(g, STEEL, [0, -0.045, 0], [0, -0.2, 0], 0.0335)
			rod(g, COPPER, [0, -0.2, 0], [0, -0.212, 0], 0.0345)
			rod(g, STEEL, [0, -0.33, 0], [0, -0.41, 0], 0.029)
			for (const side of [-1, 1])
				piston(
					g,
					[side * 0.036, -0.035, 0.028],
					[side * 0.031, -THIGH + 0.055, 0.03],
					0.0145,
					0.58,
				)
			piston(g, [0, -0.05, -0.045], [0, -THIGH + 0.03, -0.044], 0.018, 0.5)
			box(g, STEEL, 0, -0.12, 0.049, 0.05, 0.15, 0.013, 0.006)
			line(
				g,
				SLEEVE,
				[
					[0.04, 0.0, -0.03],
					[0.057, -0.17, -0.034],
					[0.036, -THIGH + 0.02, -0.03],
				],
				0.0075,
			)
			box(g, BRIGHT, 0, -0.27, 0.05, 0.036, 0.1, 0.012, 0.005)
			bearing(g, 0, -THIGH, 0, 0.05, 0.075)
		},
		1.5,
		1.42,
	)
}

function shin() {
	return part(
		(g) => {
			for (const side of [-1, 1]) {
				rod(
					g,
					BRIGHT,
					[side * 0.024, -0.02, 0.006],
					[side * 0.017, -SHIN + 0.02, 0],
					0.0125,
				)
				rod(
					g,
					STEEL,
					[side * 0.024, -0.06, 0.006],
					[side * 0.021, -0.19, 0.004],
					0.0185,
				)
			}
			// The front blade gives the lower leg a readable silhouette.
			const blade = box(g, STEEL, 0, -0.175, 0.034, 0.034, 0.27, 0.02, 0.009)
			blade.rotation.x = 0.045
			box(g, BRIGHT, 0, -0.045, 0.042, 0.052, 0.062, 0.018, 0.008)
			piston(g, [0, -0.05, -0.038], [0, -SHIN + 0.01, -0.03], 0.0175, 0.46)
			for (const y of [-0.24, -0.32])
				box(g, SLEEVE, 0, y, 0.003, 0.058, 0.014, 0.034, 0.005)
			line(
				g,
				COPPER,
				[
					[0.03, -0.03, -0.02],
					[0.044, -0.2, -0.018],
					[0.024, -SHIN + 0.03, -0.012],
				],
				0.005,
			)
			bearing(g, 0, -SHIN, 0, 0.034, 0.062)
		},
		1.45,
		1.38,
	)
}

function foot() {
	return part(
		(g) => {
			box(g, STEEL, 0, -0.032, 0.035, 0.07, 0.036, 0.14, 0.012)
			box(g, BRIGHT, 0, -0.052, -0.058, 0.056, 0.05, 0.052, 0.013)
			piston(g, [0, -0.005, -0.04], [0, -0.03, 0.085], 0.0085)
			for (const x of [-0.029, 0, 0.029]) {
				box(g, BRIGHT, x, -0.056, 0.132, 0.023, 0.026, 0.075, 0.008)
				box(g, SLEEVE, x, -0.075, 0.132, 0.024, 0.016, 0.082, 0.005)
				cylinder(g, STEEL, x, -0.045, 0.1, 0.0125, 0.021, 14).rotation.z =
					Math.PI / 2
			}
			box(g, SLEEVE, 0, -0.077, -0.055, 0.06, 0.014, 0.06, 0.005)
		},
		1.3,
		1.12,
	)
}

function ribcage() {
	return part(
		(g) => {
			// Vertebrae run from the pelvis to the neck.
			for (let i = 0; i < 9; i++) {
				const y = -0.005 + i * 0.058
				const z = -0.052 - 0.024 * Math.sin((i / 8) * Math.PI)
				cylinder(g, i % 2 ? SLEEVE : STEEL, 0, y, z, 0.029, 0.036, 20)
				cylinder(g, BRIGHT, 0, y + 0.024, z, 0.033, 0.013, 20)
				box(g, STEEL, 0, y, z - 0.036, 0.016, 0.026, 0.036, 0.005)
			}
			for (const side of [-1, 1]) {
				piston(
					g,
					[side * 0.054, 0.0, 0.026],
					[side * 0.075, 0.19, 0.035],
					0.0135,
				)
				piston(
					g,
					[side * 0.074, 0.005, -0.045],
					[side * 0.1, 0.2, -0.05],
					0.0115,
				)
				// Open ribs wrap a sealed power cell. Every pair has its own width.
				for (let i = 0; i < 5; i++) {
					const y = 0.2 + i * 0.054
					const width = [0.118, 0.137, 0.15, 0.152, 0.139][i]
					const depth = [0.082, 0.096, 0.104, 0.102, 0.088][i]
					const points = Array.from({ length: 8 }, (_, j) => {
						const a = -1.36 + (j / 7) * 2.62
						return [
							side * Math.cos(a) * width,
							y - 0.034 * (j / 7),
							Math.sin(a) * depth - 0.006,
						] as [number, number, number]
					})
					line(g, i % 2 ? BRIGHT : STEEL, points, 0.0098)
				}
				// Collar bones and shoulder mounts.
				rod(
					g,
					BRIGHT,
					[side * 0.024, 0.452, 0.066],
					[side * 0.182, 0.472, 0.012],
					0.0145,
				)
				rod(
					g,
					STEEL,
					[side * 0.03, 0.448, -0.056],
					[side * 0.18, 0.462, -0.022],
					0.018,
				)
				bearing(g, side * 0.186, SHOULDER.y, -0.002, 0.054, 0.045)
				piston(
					g,
					[side * 0.045, 0.32, -0.082],
					[side * 0.17, 0.44, -0.045],
					0.0125,
				)
				line(
					g,
					SLEEVE,
					[
						[side * 0.042, 0.17, -0.072],
						[side * 0.098, 0.28, -0.125],
						[side * 0.075, 0.4, -0.12],
						[side * 0.034, 0.5, -0.062],
					],
					0.0095,
				)
				line(
					g,
					COPPER,
					[
						[side * 0.034, 0.19, -0.075],
						[side * 0.07, 0.3, -0.132],
						[side * 0.052, 0.45, -0.1],
					],
					0.0055,
				)
			}
			cylinder(g, SLEEVE, 0, 0.312, -0.004, 0.068, 0.205, 32)
			for (const y of [0.226, 0.27, 0.314, 0.358, 0.4])
				ring(
					g,
					y === 0.314 ? COPPER : STEEL,
					0,
					y,
					-0.004,
					0.0695,
					0.0055,
				).rotation.x = Math.PI / 2
			box(g, RED, 0, 0.292, 0.064, 0.008, 0.055, 0.008)
			// The split sternum leaves the cell's status light visible.
			for (const side of [-1, 1]) {
				const plate = box(
					g,
					STEEL,
					side * 0.031,
					0.345,
					0.096,
					0.043,
					0.2,
					0.018,
					0.008,
				)
				plate.rotation.set(0.1, side * 0.24, side * 0.07)
				for (const y of [0.275, 0.41])
					cylinder(
						g,
						BRIGHT,
						side * 0.034,
						y,
						0.105,
						0.0075,
						0.013,
						6,
					).rotation.x = Math.PI / 2
			}
			// Bare chest plates taper to the waist and stop short of the ribs.
			for (const side of [-1, 1]) {
				const chest = box(
					g,
					STEEL,
					side * 0.088,
					0.392,
					0.079,
					0.088,
					0.092,
					0.03,
					0.013,
				)
				chest.rotation.set(-0.12, side * 0.52, side * 0.1)
				const trim = box(
					g,
					BRIGHT,
					side * 0.082,
					0.34,
					0.09,
					0.066,
					0.016,
					0.022,
					0.006,
				)
				trim.rotation.set(0, side * 0.52, side * 0.2)
			}
			// Battery pack uses the same worn paint as the drones.
			box(g, STEEL, 0, 0.335, -0.125, 0.155, 0.19, 0.06, 0.018)
			box(g, ENAMEL, 0, 0.342, -0.158, 0.115, 0.135, 0.014, 0.006)
			box(g, ORANGE, 0, 0.385, -0.1665, 0.115, 0.013, 0.003)
			for (let i = 0; i < 4; i++)
				box(g, SLEEVE, 0, 0.297 + i * 0.013, -0.1665, 0.07, 0.005, 0.003)
		},
		1.24,
		1.26,
	)
}

function upperArm() {
	return part((g) => {
		bearing(g, 0, 0, 0, 0.05, 0.05)
		rod(g, BRIGHT, [0, -0.02, 0], [0, -ARM + 0.02, 0], 0.0155)
		rod(g, STEEL, [0, -0.045, 0], [0, -0.15, 0], 0.0265)
		piston(g, [0, -0.03, 0.036], [0, -ARM + 0.025, 0.031], 0.0125)
		piston(g, [0, -0.045, -0.034], [0, -ARM + 0.01, -0.03], 0.0115, 0.44)
		// Unequal shoulder guards suggest field repairs.
		box(g, STEEL, 0, 0.032, 0, 0.082, 0.03, 0.105, 0.013)
		bearing(g, 0, -ARM, 0, 0.0345, 0.056)
	}, 1.42)
}

function forearm() {
	return part((g) => {
		for (const side of [-1, 1])
			rod(
				g,
				BRIGHT,
				[side * 0.017, -0.02, 0],
				[side * 0.012, -FOREARM + 0.02, 0],
				0.0095,
			)
		rod(g, STEEL, [0, -0.045, 0], [0, -0.15, 0], 0.0275)
		rod(g, SLEEVE, [0, -0.15, 0], [0, -0.17, 0], 0.0235)
		piston(g, [0, -0.035, -0.029], [0, -FOREARM + 0.03, -0.018], 0.0095)
		cylinder(g, BRIGHT, 0, -FOREARM + 0.012, 0, 0.0225, 0.021, 20)
	}, 1.4)
}

function hand(side: number) {
	return part((g) => {
		box(g, STEEL, 0, -0.035, 0, 0.026, 0.056, 0.06, 0.009)
		// Three closed fingers and a thumb wrap around the grip.
		for (let i = 0; i < 3; i++) {
			const z = -0.021 + i * 0.021
			rod(g, BRIGHT, [0, -0.057, z], [-side * 0.022, -0.082, z], 0.0076)
			rod(
				g,
				BRIGHT,
				[-side * 0.022, -0.082, z],
				[-side * 0.047, -0.07, z],
				0.0067,
			)
			rod(
				g,
				SLEEVE,
				[-side * 0.047, -0.07, z],
				[-side * 0.05, -0.05, z],
				0.0068,
			)
			for (const [x, y] of [
				[0, -0.057],
				[-side * 0.022, -0.082],
				[-side * 0.047, -0.07],
			])
				cylinder(g, STEEL, x, y, z, 0.0098, 0.015, 12).rotation.x = Math.PI / 2
		}
		rod(
			g,
			BRIGHT,
			[-side * 0.01, -0.03, 0.03],
			[-side * 0.043, -0.042, 0.034],
			0.0082,
		)
	})
}

function neck() {
	return part((g) => {
		for (let i = 0; i < 4; i++) {
			cylinder(
				g,
				i % 2 ? BRIGHT : SLEEVE,
				0,
				0.012 + i * 0.024,
				-0.012,
				0.024,
				0.021,
				20,
			)
		}
		for (const side of [-1, 1]) {
			piston(
				g,
				[side * 0.05, -0.01, 0.028],
				[side * 0.034, 0.095, 0.018],
				0.0085,
			)
			piston(
				g,
				[side * 0.045, -0.005, -0.05],
				[side * 0.032, 0.1, -0.045],
				0.0085,
			)
		}
	}, 1.4)
}

function head() {
	return part(
		(g) => {
			// A narrow machined cranium above an instrument face, not a human skull.
			const crown = new T.Mesh(new T.SphereGeometry(1, 40, 28), STEEL)
			crown.scale.set(0.077, 0.082, 0.101)
			crown.position.set(0, 0.098, -0.012)
			g.add(crown)
			for (const side of [-1, 1]) {
				const seam = new T.Mesh(
					new T.TorusGeometry(0.1, 0.0032, 6, 36, Math.PI * 0.94),
					SLEEVE,
				)
				seam.scale.set(1.01, 0.83, 1)
				seam.rotation.set(0, Math.PI / 2, 0)
				seam.position.set(side * 0.026, 0.0995, -0.012)
				g.add(seam)
				box(
					g,
					BRIGHT,
					side * 0.062,
					0.049,
					0.03,
					0.018,
					0.064,
					0.074,
					0.008,
				).rotation.z = -side * 0.2
				box(
					g,
					STEEL,
					side * 0.047,
					0.006,
					0.045,
					0.016,
					0.052,
					0.067,
					0.007,
				).rotation.z = side * 0.24
				cylinder(
					g,
					BRIGHT,
					side * 0.077,
					0.085,
					-0.012,
					0.025,
					0.014,
					28,
				).rotation.z = Math.PI / 2
				cylinder(
					g,
					SLEEVE,
					side * 0.081,
					0.085,
					-0.012,
					0.016,
					0.014,
					24,
				).rotation.z = Math.PI / 2
				piston(
					g,
					[side * 0.066, 0.066, -0.026],
					[side * 0.05, 0.0, 0.046],
					0.0062,
				)
				rod(
					g,
					COPPER,
					[side * 0.04, 0.02, -0.06],
					[side * 0.064, 0.07, -0.05],
					0.0045,
				)
			}
			box(g, STEEL, 0, 0.109, 0.074, 0.123, 0.023, 0.04, 0.01).rotation.x = 0.2
			box(g, SLEEVE, 0, 0.078, 0.066, 0.112, 0.042, 0.04, 0.012)
			box(g, BRIGHT, 0, 0.049, 0.081, 0.083, 0.016, 0.028, 0.006)
			// One off-center optic and two dark range-finding cameras.
			for (const [r, d, material] of [
				[0.0205, 0.018, BRIGHT],
				[0.0165, 0.023, SLEEVE],
				[0.011, 0.027, RED],
			] as const)
				cylinder(g, material, 0.026, 0.079, 0.086, r, d, 28).rotation.x =
					Math.PI / 2
			for (const [x, y, r] of [
				[-0.018, 0.084, 0.0092],
				[-0.038, 0.075, 0.0068],
			]) {
				cylinder(g, BRIGHT, x, y, 0.086, r, 0.014, 20).rotation.x = Math.PI / 2
				cylinder(g, SLEEVE, x, y, 0.088, r * 0.72, 0.016, 20).rotation.x =
					Math.PI / 2
			}
			// Cooling vanes take the place of a mouth.
			box(g, SLEEVE, 0, 0.012, 0.062, 0.066, 0.052, 0.04, 0.009)
			for (let i = 0; i < 5; i++)
				box(
					g,
					BRIGHT,
					-0.026 + i * 0.013,
					0.011,
					0.085,
					0.0048,
					0.046,
					0.009,
					0.002,
				)
			box(g, STEEL, 0, -0.019, 0.064, 0.076, 0.015, 0.046, 0.006)
		},
		1.14,
		1.08,
	)
}

function rifle() {
	return part((g) => {
		box(g, GRAPHITE, 0, 0, 0.02, 0.046, 0.074, 0.3, 0.01)
		box(g, SLEEVE, 0, 0.008, 0.245, 0.051, 0.057, 0.17, 0.011)
		for (let i = 0; i < 5; i++)
			for (const side of [-1, 1])
				box(
					g,
					GRAPHITE,
					side * 0.0265,
					0.008,
					0.18 + i * 0.031,
					0.004,
					0.027,
					0.013,
				)
		cylinder(g, GRAPHITE, 0, 0.012, 0.39, 0.0125, 0.17, 20).rotation.x =
			Math.PI / 2
		cylinder(g, FRAME, 0, 0.012, 0.452, 0.0195, 0.066, 20).rotation.x =
			Math.PI / 2
		for (let i = 0; i < 3; i++)
			box(g, SLEEVE, 0, 0.012, 0.435 + i * 0.016, 0.041, 0.012, 0.006)
		box(g, GRAPHITE, 0, 0.049, 0.09, 0.022, 0.014, 0.37, 0.003)
		for (let i = 0; i < 17; i++)
			box(g, SLEEVE, 0, 0.058, -0.075 + i * 0.0205, 0.023, 0.006, 0.009)
		// Stock, grip and curved magazine.
		rod(g, FRAME, [0, 0.012, -0.12], [0, 0.012, -0.24], 0.014)
		box(g, SLEEVE, 0, -0.012, -0.245, 0.038, 0.105, 0.05, 0.012)
		box(g, SLEEVE, 0, -0.082, -0.075, 0.033, 0.105, 0.045, 0.01).rotation.x =
			-0.28
		for (let i = 0; i < 4; i++)
			box(
				g,
				i % 2 ? SLEEVE : GRAPHITE,
				0,
				-0.055 - i * 0.034,
				0.062 + i * i * 0.0032,
				0.029,
				0.037,
				0.06,
				0.006,
			).rotation.x = -i * 0.065
		box(g, ORANGE, 0.0235, 0.012, -0.045, 0.002, 0.024, 0.06)
		// Laser designator under the barrel.
		box(g, GRAPHITE, 0, -0.037, 0.3, 0.032, 0.03, 0.095, 0.008)
		cylinder(g, FRAME, 0, -0.037, 0.35, 0.0115, 0.013, 20).rotation.x =
			Math.PI / 2
		cylinder(g, RED, 0, -0.037, 0.355, 0.006, 0.008, 16).rotation.x =
			Math.PI / 2
	})
}

const PELVIS = pelvis()
const THIGH_MODEL = thigh()
const SHIN_MODEL = shin()
const FOOT = foot()
const RIBS = ribcage()
const ARM_MODEL = upperArm()
const FOREARM_MODEL = forearm()
const HANDS = [hand(-1), hand(1)]
const NECK = neck()
const HEAD = head()
const RIFLE = rifle()

const target = new T.Vector3()
const pole = new T.Vector3()
const grip = new T.Vector3()
const wrist = new T.Quaternion()

export function makeSentinel() {
	const root = new T.Group()
	root.rotation.order = 'YXZ'
	const hips = PELVIS.clone()
	hips.rotation.order = 'YXZ'
	root.add(hips)
	const legs = [-1, 1].map((side) => {
		const upper = THIGH_MODEL.clone()
		const lower = SHIN_MODEL.clone()
		const sole = FOOT.clone()
		upper.position.set(side * HIP.x, HIP.y, 0)
		lower.position.y = -THIGH
		sole.position.y = -SHIN
		lower.add(sole)
		upper.add(lower)
		hips.add(upper)
		return { side, upper, lower, sole }
	})
	const torso = RIBS.clone()
	torso.rotation.order = 'YXZ'
	torso.position.y = 0.09
	hips.add(torso)
	const collar = NECK.clone()
	collar.position.set(0, 0.49, -0.018)
	const skull = HEAD.clone()
	skull.rotation.order = 'YXZ'
	skull.position.set(0, 0.105, 0.004)
	collar.add(skull)
	torso.add(collar)
	const eye = glow(skull, 0xff2307, 0.17, 0.03, 0.079, 0.114)
	const flare = glow(skull, 0xff2700, 0.36, 0.03, 0.079, 0.118)
	flare.scale.y = 0.014
	const gun = RIFLE.clone()
	gun.rotation.order = 'YXZ'
	torso.add(gun)
	const muzzle = new T.Object3D()
	muzzle.position.set(0, 0.012, 0.5)
	const emitter = new T.Object3D()
	emitter.position.set(0, -0.037, 0.36)
	gun.add(muzzle, emitter)
	const arms = [-1, 1].map((side, i) => {
		const upper = ARM_MODEL.clone()
		const lower = FOREARM_MODEL.clone()
		const fist = HANDS[i].clone()
		upper.position.set(side * SHOULDER.x, SHOULDER.y, 0)
		lower.position.y = -ARM
		fist.position.y = -FOREARM
		lower.add(fist)
		upper.add(lower)
		torso.add(upper)
		return { side, upper, lower, fist }
	})
	const pose = {
		height: 0.93,
		lean: 0,
		twist: 0,
		raise: 0,
		tilt: 0,
		look: 0,
		kick: 0,
	}
	let lastRounds = 0

	function update(sentinel: Sentinel, dt: number, time: number) {
		const { state, timer, travel, rounds } = sentinel
		const alive = state !== 'dead'
		const cycle = travel / 1.48
		const pace = Math.min(1, Math.abs(sentinel.speed) / 1.5)
		const phase = cycle * Math.PI * 2
		const goal = {
			height: 0.925,
			lean: 0.04,
			twist: 0,
			raise: 0,
			tilt: 0,
			look: 0,
		}
		if (state === 'walk') {
			goal.height = 0.91 + pace * 0.017 * Math.cos(phase * 2)
			goal.lean = 0.07 * pace + 0.025
			goal.twist = 0.1 * pace * Math.sin(phase)
		}
		if (state === 'drop') goal.lean = -0.05
		if (state === 'land') {
			// Absorb the fall on one arm, then stand and find the player.
			const crouched = 1 - T.MathUtils.smoothstep(timer, 0.32, 0.86)
			goal.height = 0.925 - 0.44 * crouched
			goal.lean = 0.04 + 0.62 * crouched
			goal.look = -0.35 * crouched
		}
		if (state === 'aim' || state === 'burst') {
			goal.raise = 1
			goal.height = 0.895
			goal.lean = 0.09
			const dy = sentinel.aim.y - (sentinel.position.y + MUZZLE_HEIGHT)
			const reach = Math.hypot(
				sentinel.aim.x - sentinel.position.x,
				sentinel.aim.z - sentinel.position.z,
			)
			goal.tilt = -Math.atan2(dy, Math.max(0.6, reach - 0.6))
		}
		if (state === 'stagger') {
			const force = Math.exp(-timer * 5)
			goal.lean = -0.34 * force
			goal.twist = 0.5 * sentinel.flank * force
			goal.height = 0.87
			goal.look = 0.2 * force
		}
		const drop = alive ? 0 : timer
		if (!alive) {
			goal.height = 0.925 - 0.2 * T.MathUtils.smoothstep(drop, 0, 0.35)
			goal.lean = -0.12
			goal.look = -0.4
			goal.twist = 0.25 * sentinel.flank
		}
		const rate = state === 'land' && timer < 0.2 ? 32 : 11
		for (const key of [
			'height',
			'lean',
			'twist',
			'raise',
			'tilt',
			'look',
		] as const)
			pose[key] = T.MathUtils.damp(pose[key], goal[key], rate, dt)
		if (rounds > lastRounds && state === 'burst') pose.kick = 1
		lastRounds = state === 'burst' ? rounds : 0
		pose.kick *= Math.exp(-dt * 17)

		root.position.copy(sentinel.position)
		root.rotation.y = sentinel.yaw
		// Topple backwards about the heels, with one small rebound.
		const angle = Math.min(1, (Math.max(0, drop - 0.12) / 0.72) ** 2)
		const settle =
			drop > 0.84
				? Math.max(0, 0.06 * Math.sin((drop - 0.84) * 14)) *
					Math.exp(-(drop - 0.84) * 7)
				: 0
		root.rotation.x = -(angle - settle) * 1.5
		root.position.y += angle * 0.13 - Math.max(0, drop - 13) * 0.45
		hips.position.y = pose.height
		hips.position.x = state === 'walk' ? Math.sin(phase) * 0.018 * pace : 0
		hips.rotation.y = -pose.twist * 0.5
		hips.rotation.z = state === 'walk' ? Math.sin(phase) * 0.026 * pace : 0
		torso.rotation.set(pose.lean - pose.kick * 0.028, pose.twist, 0)
		const jitter = alive ? Math.sin(time * 23) * 0.004 : 0
		skull.rotation.set(
			pose.look - pose.lean + pose.tilt * 0.6 + jitter,
			-pose.twist * 0.5 + (state === 'walk' ? Math.sin(time * 1.7) * 0.09 : 0),
			alive ? 0 : 0.35,
		)

		legs.forEach(({ side, upper, lower, sole }) => {
			const p = T.MathUtils.euclideanModulo(cycle + (side < 0 ? 0 : 0.5), 1)
			const stance = 0.6
			const stride = 1.48 * stance * pace * 0.82
			let z = 0.0
			let y = ANKLE
			let roll = 0
			let spread = 0.018
			if (state === 'walk') {
				if (p < stance) {
					const q = p / stance
					z += (0.5 - q) * stride
					// Heel off at the end of each contact.
					roll = T.MathUtils.smoothstep(q, 0.72, 1) * 0.42 * pace
					y += roll * 0.09
				} else {
					const q = (p - stance) / (1 - stance)
					z += (T.MathUtils.smoothstep(q, 0, 1) - 0.5) * stride
					y += Math.sin(q * Math.PI) * 0.105 * pace
					roll = (0.42 * (1 - q) - 0.16 * q) * pace
				}
			} else if (state === 'aim' || state === 'burst' || state === 'stagger') {
				z = side * -0.15
				spread = 0.05
			} else if (state === 'land') {
				z = side * -0.13
				spread = 0.045
			} else if (state === 'drop') {
				y += side < 0 ? 0.16 : 0.05
				z = side < 0 ? 0.1 : -0.06
				roll = 0.4
			} else if (!alive) {
				z = side * 0.1
				spread = 0.09
				y += side > 0 ? 0.05 * angle : 0
				roll = 0.5 * angle
			}
			target.set(side * (HIP.x + spread), y - pose.height, z)
			bend(upper, lower, target, THIGH, SHIN, pole.set(side * 0.12, 0, 1))
			level(sole, upper, lower, roll)
		})

		// Carry low while walking. Bring the stock to the shoulder to aim.
		const { raise } = pose
		const loose = alive ? 0 : T.MathUtils.smoothstep(drop, 0.1, 0.7)
		gun.position.set(
			T.MathUtils.lerp(-0.03, -0.13, raise) - loose * 0.36,
			T.MathUtils.lerp(0.235, 0.415, raise) - loose * 0.1,
			T.MathUtils.lerp(0.25, 0.27, raise) - pose.kick * 0.035 - loose * 0.32,
		)
		gun.rotation.set(
			T.MathUtils.lerp(0.5, pose.tilt - pose.lean, raise) - pose.kick * 0.035,
			T.MathUtils.lerp(0.62, -pose.twist, raise) + loose * 0.7,
			T.MathUtils.lerp(0.18, 0, raise),
		)
		gun.updateMatrix()
		for (const { side, upper, lower, fist } of arms) {
			// The model faces +Z, so its right hand is on the negative X side.
			if (side < 0) grip.set(-0.022, -0.07, -0.085)
			else grip.set(0.028, -0.03, 0.2)
			target.copy(grip).applyMatrix4(gun.matrix)
			target.x += side * 0.035
			target.y += side < 0 ? 0.03 : -0.045
			if (loose)
				target.lerp(grip.set(side * 0.52, 0.18 + side * 0.09, -0.06), loose)
			bend(
				upper,
				lower,
				target,
				ARM,
				FOREARM,
				pole.set(side * 0.75, -0.9, -0.35),
			)
			wrist.copy(upper.quaternion).multiply(lower.quaternion).invert()
			fist.quaternion.copy(wrist).multiply(gun.quaternion)
			fist.rotateX(side < 0 ? -0.35 : -1.15)
			if (loose) fist.quaternion.slerp(wrist.identity(), loose)
		}
		eye.visible = flare.visible =
			alive || (timer < 1.5 && Math.sin(timer * 47) > 0.1)
		const alert = state === 'aim' || state === 'burst'
		eye.scale.setScalar(alert ? 0.25 : 0.17)
		flare.scale.x = alert ? 0.72 : 0.36
	}
	return { root, update, height: 1.36, muzzle, emitter }
}
