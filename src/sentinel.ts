import * as T from 'three'
import { box, combine, cylinder, glow, line, plate, ring } from './models.ts'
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
import { armorPaint, bluedMetal } from './materials.ts'
import {
	limping,
	MUZZLE_HEIGHT,
	SENTINEL_SCALE,
	type Sentinel,
	type Zone,
} from './ground.ts'

const THIGH = 0.45
const SHIN = 0.43
const ANKLE = 0.085
const ARM = 0.29
const FOREARM = 0.27
const HIP = { x: 0.135, y: -0.035 }
const SHOULDER = { x: 0.278, y: 0.445 }

// Painted armor over a bare frame. Dark joints separate the two.
const STEEL = bluedMetal(0x596163, 0.36)
const BRIGHT = bluedMetal(0xa9b0af, 0.27)
const ARMOR = armorPaint(0xc3c2b0)
const HAZARD = armorPaint(0xff6a1c)
const EMBER = new T.MeshBasicMaterial({ color: new T.Color(5.5, 0.16, 0.02) })

type Outline = [number, number][]
/** Flip a plate drawn for the left side, where X points outward. */
function facing(outline: Outline, side: number): Outline {
	return outline.map(([x, y]) => [x * side, y])
}
/** Complete an outline that is symmetrical about the vertical axis. */
function mirrored(half: Outline): Outline {
	return [
		...half,
		...half.toReversed().map(([x, y]): [number, number] => [-x, y]),
	]
}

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
			const front = plate(
				g,
				ARMOR,
				mirrored([
					[0.058, 0.062],
					[0.066, 0.02],
					[0.036, -0.075],
					[0.014, -0.115],
				]),
				0.026,
			)
			front.position.set(0, 0.005, 0.092)
			front.rotation.x = 0.1
			box(g, HAZARD, 0, 0.034, 0.108, 0.05, 0.009, 0.004)
			for (const side of [-1, 1]) {
				// Loose skirts hang over the hip bearings.
				const skirt = plate(
					g,
					ARMOR,
					[
						[-0.066, 0.05],
						[0.05, 0.062],
						[0.066, 0.01],
						[0.044, -0.085],
						[-0.03, -0.1],
						[-0.07, -0.03],
					],
					0.018,
				)
				skirt.position.set(side * 0.183, 0.02, 0.004)
				skirt.rotation.set(0, (side * Math.PI) / 2, side * 0.17)
			}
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
			const cuisse = plate(
				g,
				ARMOR,
				mirrored([
					[0.036, -0.055],
					[0.048, -0.13],
					[0.043, -0.24],
					[0.026, -0.34],
				]),
				0.026,
				0.005,
				(p) => (p.z -= 9 * p.x * p.x),
			)
			cuisse.position.z = 0.071
			box(g, SLEEVE, 0, -0.135, 0.084, 0.03, 0.006, 0.004)
			box(g, SLEEVE, 0, -0.15, 0.084, 0.03, 0.006, 0.004)
			for (const side of [-1, 1]) {
				const flank = plate(
					g,
					ARMOR,
					[
						[-0.036, -0.08],
						[0.034, -0.07],
						[0.044, -0.16],
						[0.024, -0.3],
						[-0.022, -0.27],
					],
					0.012,
					0.004,
				)
				flank.position.x = side * 0.056
				flank.rotation.y = (side * Math.PI) / 2
			}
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
			const calf = plate(
				g,
				ARMOR,
				mirrored([
					[0.026, -0.07],
					[0.04, -0.13],
					[0.032, -0.24],
					[0.014, -0.31],
				]),
				0.022,
				0.005,
				(p) => (p.z += 8 * p.x * p.x),
			)
			calf.position.z = -0.066
			bearing(g, 0, -SHIN, 0, 0.034, 0.062)
		},
		1.45,
		1.38,
	)
}

function foot() {
	return part((g) => {
		// A cast instep over two cleated toes, broad enough for the weight.
		const instep = plate(
			g,
			ARMOR,
			[
				[-0.085, -0.012],
				[-0.035, 0.034],
				[0.03, 0.03],
				[0.112, -0.022],
				[0.118, -0.058],
				[-0.085, -0.058],
			],
			0.116,
			0.009,
			(p) => (p.z *= 1 - 2.6 * Math.max(0, p.y + 0.03)),
		)
		// Outline X runs along the foot.
		instep.rotation.y = -Math.PI / 2
		box(g, SLEEVE, 0, -0.068, 0.012, 0.108, 0.026, 0.19, 0.008)
		for (const side of [-1, 1]) {
			const toe = plate(
				g,
				STEEL,
				[
					[0.108, -0.028],
					[0.152, -0.04],
					[0.185, -0.066],
					[0.182, -0.08],
					[0.108, -0.08],
				],
				0.05,
				0.006,
			)
			toe.rotation.y = -Math.PI / 2
			toe.position.x = side * 0.0295
			toe.updateMatrix()
			piston(g, [side * 0.044, 0.0, -0.05], [side * 0.05, -0.03, 0.08], 0.0095)
			for (let i = 0; i < 3; i++)
				box(
					g,
					SLEEVE,
					side * 0.0295,
					-0.079,
					0.122 + i * 0.022,
					0.05,
					0.012,
					0.01,
				)
		}
		const heel = plate(
			g,
			STEEL,
			mirrored([
				[0.034, 0.01],
				[0.046, -0.04],
				[0.038, -0.08],
			]),
			0.026,
		)
		heel.position.z = -0.088
	})
}

/** Two overlapping shells, open underneath so the arm can swing. */
function pauldron(side: number) {
	const g = new T.Group()
	const narrow = (p: T.Vector3) => {
		p.z *= 1 - 1.5 * Math.max(0, 0.03 - p.y)
	}
	plate(
		g,
		ARMOR,
		facing(
			[
				[-0.062, 0.062],
				[-0.03, 0.098],
				[0.052, 0.09],
				[0.112, 0.042],
				[0.13, -0.03],
				[0.112, -0.036],
				[0.09, 0.022],
				[0.04, 0.062],
				[-0.03, 0.068],
				[-0.058, 0.05],
			],
			side,
		),
		0.2,
		0.008,
		narrow,
	)
	const lame = plate(
		g,
		ARMOR,
		facing(
			[
				[0.088, 0.02],
				[0.112, 0.0],
				[0.118, -0.06],
				[0.1, -0.112],
				[0.086, -0.108],
				[0.098, -0.058],
			],
			side,
		),
		0.16,
		0.006,
		narrow,
	)
	lame.position.x = -side * 0.003
	const stripe = plate(
		g,
		HAZARD,
		facing(
			[
				[-0.028, 0.0995],
				[0.0525, 0.0918],
				[0.1135, 0.0435],
				[0.108, 0.0385],
				[0.05, 0.086],
				[-0.028, 0.094],
			],
			side,
		),
		0.022,
		0.0015,
	)
	stripe.position.z = side > 0 ? 0.052 : -0.052
	for (const z of [-0.07, 0.07])
		cylinder(g, STEEL, side * 0.02, 0.096, z * 0.95, 0.0085, 0.01, 6)
	return g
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
			// Battery pack uses the same worn paint as the drones.
			box(g, STEEL, 0, 0.335, -0.125, 0.155, 0.19, 0.06, 0.018)
			box(g, ENAMEL, 0, 0.342, -0.158, 0.115, 0.135, 0.014, 0.006)
			box(g, ORANGE, 0, 0.385, -0.1665, 0.115, 0.013, 0.003)
			for (let i = 0; i < 4; i++)
				box(g, SLEEVE, 0, 0.297 + i * 0.013, -0.1665, 0.07, 0.005, 0.003)
			// A sealed core fills the space behind the armor.
			box(g, SLEEVE, 0, 0.1, 0.002, 0.105, 0.21, 0.1, 0.03)
			box(g, GRAPHITE, 0, 0.34, 0.03, 0.2, 0.25, 0.13, 0.04)
			// Overlapping belly plates bend with the spine.
			for (let i = 0; i < 3; i++) {
				const belly = plate(
					g,
					i === 1 ? STEEL : ARMOR,
					mirrored([
						[0.056 + i * 0.012, 0.034],
						[0.062 + i * 0.012, 0.012],
						[0.044 + i * 0.012, -0.03],
					]),
					0.02,
					0.005,
					(p) => (p.z -= 5 * p.x * p.x),
				)
				belly.position.set(0, 0.04 + i * 0.058, 0.066 + i * 0.009)
				belly.rotation.x = 0.16
			}
			for (const side of [-1, 1]) {
				// Heat exchangers either side of the battery, with glowing cores.
				cylinder(g, GRAPHITE, side * 0.108, 0.35, -0.128, 0.034, 0.22, 24)
				for (let i = 0; i < 7; i++)
					cylinder(
						g,
						STEEL,
						side * 0.108,
						0.265 + i * 0.028,
						-0.128,
						0.041,
						0.011,
						24,
					)
				cylinder(g, SLEEVE, side * 0.108, 0.466, -0.128, 0.03, 0.03, 24)
				cylinder(g, EMBER, side * 0.108, 0.476, -0.128, 0.02, 0.014, 20)
				// A raised collar protects the neck from the sides.
				const gorget = plate(
					g,
					ARMOR,
					facing(
						[
							[-0.075, 0],
							[0.07, 0.004],
							[0.052, 0.062],
							[-0.045, 0.078],
							[-0.08, 0.045],
						],
						1,
					),
					0.018,
				)
				gorget.position.set(side * 0.088, 0.476, -0.006)
				gorget.rotation.set(0, (side * Math.PI) / 2, -side * 0.24)
				// Sloping armor covers the collar bone.
				const trapezius = plate(
					g,
					ARMOR,
					facing(
						[
							[0.045, 0.062],
							[0.045, -0.07],
							[0.185, -0.062],
							[0.2, 0.03],
							[0.12, 0.074],
						],
						side,
					),
					0.018,
				)
				trapezius.position.set(0, 0.518, 0.006)
				trapezius.rotation.set(-Math.PI / 2 + 0.22, side * 0.1, 0)
				const shoulder = pauldron(side)
				// Undo this part's widening for the finished shapes.
				for (const piece of [...shoulder.children] as T.Mesh[]) {
					piece.updateMatrix()
					piece.geometry = piece.geometry.clone().applyMatrix4(piece.matrix)
					piece.geometry.translate(side * SHOULDER.x, SHOULDER.y, 0)
					piece.geometry.scale(1 / 1.24, 1, 1 / 1.26)
					piece.position.set(0, 0, 0)
					piece.rotation.set(0, 0, 0)
					piece.scale.set(1, 1, 1)
					g.add(piece)
				}
			}
			cylinder(g, GRAPHITE, -0.062, 0.56, -0.142, 0.004, 0.26, 10)
			cylinder(g, SLEEVE, -0.062, 0.45, -0.142, 0.009, 0.06, 12)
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
		const guard = plate(
			g,
			ARMOR,
			mirrored([
				[0.026, -0.1],
				[0.036, -0.14],
				[0.026, -0.235],
			]),
			0.018,
		)
		guard.position.z = 0.056
		for (const side of [-1, 1]) {
			const wrap = plate(
				g,
				ARMOR,
				[
					[-0.036, -0.075],
					[0.036, -0.085],
					[0.04, -0.15],
					[0.018, -0.235],
					[-0.03, -0.215],
				],
				0.012,
				0.004,
			)
			wrap.position.x = side * 0.038
			wrap.rotation.y = (side * Math.PI) / 2
		}
		const inner = plate(
			g,
			STEEL,
			mirrored([
				[0.024, -0.07],
				[0.03, -0.13],
				[0.018, -0.21],
			]),
			0.014,
		)
		inner.position.z = -0.05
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
		// A three-sided gauntlet, widest below the elbow.
		const outer = plate(
			g,
			ARMOR,
			mirrored([
				[0.026, 0.02],
				[0.037, -0.05],
				[0.024, -0.225],
			]),
			0.016,
		)
		outer.position.z = 0.047
		const inner = plate(
			g,
			STEEL,
			mirrored([
				[0.024, -0.05],
				[0.031, -0.09],
				[0.021, -0.2],
			]),
			0.014,
		)
		inner.position.z = -0.044
		for (const side of [-1, 1]) {
			const cheek = plate(
				g,
				ARMOR,
				[
					[-0.03, -0.035],
					[0.034, -0.03],
					[0.03, -0.215],
					[-0.012, -0.19],
				],
				0.012,
				0.004,
			)
			cheek.position.set(side * 0.042, 0, 0.008)
			cheek.rotation.y = (side * Math.PI) / 2
		}
		box(g, HAZARD, 0, -0.182, 0.0555, 0.04, 0.011, 0.003)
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

/** The machinery under the helmet: a sensor bar, jaw hinges and coolant lines. */
function head() {
	return part((g) => {
		box(g, GRAPHITE, 0, 0.1, -0.016, 0.106, 0.11, 0.14, 0.03)
		for (let i = 0; i < 4; i++)
			box(g, STEEL, 0, 0.158, -0.06 + i * 0.026, 0.07, 0.01, 0.012, 0.003)
		box(g, SLEEVE, 0, 0.081, 0.058, 0.118, 0.036, 0.05, 0.008)
		// One large optic in a slit, and a dimmer range finder beside it.
		box(g, EMBER, -0.022, 0.081, 0.0835, 0.05, 0.0042, 0.003)
		for (const [r, d, material] of [
			[0.0175, 0.016, BRIGHT],
			[0.0142, 0.021, SLEEVE],
			[0.0095, 0.025, RED],
		] as const)
			cylinder(g, material, 0.03, 0.081, 0.08, r, d, 28).rotation.x =
				Math.PI / 2
		for (const side of [-1, 1]) {
			cylinder(
				g,
				STEEL,
				side * 0.066,
				0.062,
				-0.008,
				0.026,
				0.022,
				28,
			).rotation.z = Math.PI / 2
			cylinder(
				g,
				SLEEVE,
				side * 0.074,
				0.062,
				-0.008,
				0.015,
				0.014,
				20,
			).rotation.z = Math.PI / 2
			piston(
				g,
				[side * 0.06, 0.05, -0.012],
				[side * 0.043, 0.004, 0.05],
				0.0075,
			)
			line(
				g,
				side > 0 ? COPPER : SLEEVE,
				[
					[side * 0.05, 0.05, -0.07],
					[side * 0.066, 0.0, -0.075],
					[side * 0.05, -0.05, -0.05],
				],
				0.007,
			)
		}
		// A plough-shaped jaw, vented along both sides.
		const jaw = plate(
			g,
			STEEL,
			[
				[0.092, 0.05],
				[0.103, 0.018],
				[0.088, -0.024],
				[0.05, -0.034],
				[-0.01, 0.006],
				[-0.012, 0.05],
			],
			0.1,
			0.008,
			(p) => (p.z *= 1.12 - 4 * p.x + 1.5 * p.y),
		)
		jaw.rotation.y = -Math.PI / 2
		for (const side of [-1, 1])
			for (let i = 0; i < 3; i++) {
				const vent = box(
					g,
					SLEEVE,
					side * 0.0435,
					0.03 - i * 0.014,
					0.058 - i * 0.003,
					0.012,
					0.0065,
					0.034,
				)
				vent.rotation.y = -side * 0.25
			}
	})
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
		cylinder(g, GRAPHITE, 0, 0.012, 0.39, 0.0165, 0.17, 20).rotation.x =
			Math.PI / 2
		cylinder(g, FRAME, 0, 0.012, 0.452, 0.027, 0.076, 8).rotation.x =
			Math.PI / 2
		// A slotted heat shield around the barrel.
		for (const side of [-1, 1])
			for (const y of [-0.012, 0.036])
				rod(g, STEEL, [side * 0.024, y, 0.3], [side * 0.024, y, 0.415], 0.0055)
		for (const z of [0.335, 0.375, 0.412])
			cylinder(g, STEEL, 0, 0.012, z, 0.034, 0.011, 8).rotation.x = Math.PI / 2
		for (let i = 0; i < 3; i++)
			box(g, SLEEVE, 0, 0.012, 0.432 + i * 0.019, 0.057, 0.014, 0.008)
		box(g, GRAPHITE, 0, 0.049, 0.09, 0.022, 0.014, 0.37, 0.003)
		for (let i = 0; i < 17; i++)
			box(g, SLEEVE, 0, 0.058, -0.075 + i * 0.0205, 0.023, 0.006, 0.009)
		// Stock, grip and curved magazine.
		rod(g, FRAME, [0, 0.012, -0.12], [0, 0.012, -0.24], 0.014)
		box(g, SLEEVE, 0, -0.012, -0.245, 0.038, 0.105, 0.05, 0.012)
		box(g, SLEEVE, 0, -0.082, -0.075, 0.033, 0.105, 0.045, 0.01).rotation.x =
			-0.28
		// A side-hung ammunition box feeds a short belt.
		const crate = plate(
			g,
			ARMOR,
			[
				[-0.055, 0.045],
				[0.062, 0.045],
				[0.07, -0.05],
				[0.05, -0.075],
				[-0.045, -0.075],
				[-0.06, -0.05],
			],
			0.085,
			0.006,
		)
		crate.position.set(0.012, -0.088, 0.07)
		crate.rotation.y = -Math.PI / 2
		for (let i = 0; i < 6; i++) {
			const a = i / 5
			cylinder(
				g,
				COPPER,
				0.038 + 0.02 * Math.sin(a * Math.PI),
				0.012 - a * 0.06,
				0.075,
				0.0062,
				0.06,
				10,
			).rotation.x = Math.PI / 2
		}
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
const GUARD = part((g) => {
	// Knee cap and shin in one casting, creased down the middle.
	const shin = plate(
		g,
		ARMOR,
		mirrored([
			[0.036, 0.052],
			[0.062, 0.018],
			[0.056, -0.055],
			[0.068, -0.12],
			[0.062, -0.21],
			[0.042, -0.35],
			[0.02, -0.375],
		]),
		0.034,
		0.007,
		(p) => (p.z -= 0.55 * Math.abs(p.x)),
	)
	shin.position.set(0, 0, 0.092)
	shin.rotation.x = 0.06
	const cap = plate(
		g,
		STEEL,
		mirrored([
			[0.022, 0.04],
			[0.04, 0.012],
			[0.03, -0.04],
		]),
		0.022,
		0.006,
	)
	cap.position.set(0, -0.002, 0.108)
	for (const side of [-1, 1])
		box(g, SLEEVE, side * 0.03, -0.165, 0.094, 0.026, 0.007, 0.01).rotation.y =
			side * 0.5
	box(g, HAZARD, 0, -0.285, 0.1, 0.012, 0.05, 0.014).rotation.x = 0.06
})
const CHEST = part((g) => {
	for (const side of [-1, 1]) {
		const breast = new T.Group()
		const pectoral = plate(
			breast,
			ARMOR,
			facing(
				[
					[0.022, 0.0],
					[0.03, 0.118],
					[0.075, 0.15],
					[0.17, 0.138],
					[0.196, 0.075],
					[0.17, 0.005],
					[0.088, -0.045],
				],
				side,
			),
			0.044,
			0.009,
		)
		pectoral.position.z = 0.004
		// Louvres cut into the outer half of the plate.
		for (let i = 0; i < 3; i++)
			box(
				breast,
				SLEEVE,
				side * (0.13 - i * 0.008),
				0.062 - i * 0.02,
				0.026,
				0.052,
				0.008,
				0.006,
			).rotation.z = side * 0.18
		for (const [x, y] of [
			[0.048, 0.112],
			[0.168, 0.116],
			[0.09, -0.022],
		])
			cylinder(breast, STEEL, side * x, y, 0.027, 0.0068, 0.008, 6).rotation.x =
				Math.PI / 2
		const lower = plate(
			breast,
			STEEL,
			facing(
				[
					[0.03, -0.015],
					[0.086, -0.06],
					[0.15, -0.018],
					[0.138, -0.075],
					[0.082, -0.128],
					[0.04, -0.09],
				],
				side,
			),
			0.026,
			0.006,
		)
		lower.position.z = -0.012
		breast.rotation.set(-0.1, side * 0.36, 0)
		breast.position.set(0, 0.315, 0.158)
		breast.updateMatrix()
		for (const piece of [...breast.children] as T.Mesh[]) {
			piece.applyMatrix4(breast.matrix)
			g.add(piece)
		}
	}
	// The keel between them carries the status light.
	const keel = plate(
		g,
		STEEL,
		mirrored([
			[0.028, 0.14],
			[0.036, 0.07],
			[0.022, -0.05],
			[0.008, -0.085],
		]),
		0.04,
		0.008,
	)
	keel.position.set(0, 0.32, 0.168)
	keel.rotation.x = -0.1
	const slot = box(g, SLEEVE, 0, 0.385, 0.184, 0.024, 0.1, 0.014, 0.003)
	slot.rotation.x = -0.1
	for (let i = 0; i < 3; i++) {
		const lamp = box(
			g,
			EMBER,
			0,
			0.356 + i * 0.029,
			0.1945 - i * 0.0029,
			0.013,
			0.02,
			0.005,
		)
		lamp.rotation.x = -0.1
	}
})
const CROWN = part((g) => {
	// A forged helmet: low brow, sloping crown and flared neck guard.
	const shell = plate(
		g,
		ARMOR,
		[
			[0.106, 0.098],
			[0.112, 0.116],
			[0.076, 0.158],
			[0.0, 0.19],
			[-0.07, 0.182],
			[-0.118, 0.13],
			[-0.13, 0.05],
			[-0.112, 0.022],
			[-0.066, 0.05],
			[-0.03, 0.098],
			[0.03, 0.103],
		],
		0.164,
		0.011,
		(p) => {
			p.z *= 1.03 - 3.4 * Math.max(0, p.y - 0.105) - 1.5 * Math.max(0, p.x)
		},
	)
	shell.rotation.y = -Math.PI / 2
	const crest = plate(
		g,
		HAZARD,
		[
			[0.1, 0.134],
			[0.074, 0.164],
			[0.0, 0.197],
			[-0.072, 0.189],
			[-0.1, 0.158],
			[-0.066, 0.176],
			[0.0, 0.182],
			[0.07, 0.15],
		],
		0.02,
		0.003,
	)
	crest.rotation.y = -Math.PI / 2
	for (const side of [-1, 1]) {
		// Cheek guards frame the slit and point down past the jaw.
		const cheek = plate(
			g,
			ARMOR,
			[
				[0.07, 0.1],
				[0.086, 0.062],
				[0.078, 0.008],
				[0.05, -0.02],
				[0.03, 0.028],
				[0.018, 0.1],
			],
			0.014,
			0.005,
		)
		cheek.position.x = side * 0.068
		cheek.rotation.y = -Math.PI / 2
		cheek.rotateX(side * 0.1)
		cheek.rotateY(side * 0.16)
	}
	box(g, GRAPHITE, 0.082, 0.128, -0.03, 0.014, 0.034, 0.05, 0.005)
	cylinder(g, STEEL, 0.084, 0.18, -0.045, 0.0032, 0.09, 8)
})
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
	root.scale.setScalar(SENTINEL_SCALE)
	const hips = PELVIS.clone()
	hips.rotation.order = 'YXZ'
	root.add(hips)
	const legs = [-1, 1].map((side) => {
		const upper = THIGH_MODEL.clone()
		const lower = SHIN_MODEL.clone()
		const guard = GUARD.clone()
		lower.add(guard)
		const sole = FOOT.clone()
		upper.position.set(side * HIP.x, HIP.y, 0)
		lower.position.y = -THIGH
		sole.position.y = -SHIN
		lower.add(sole)
		upper.add(lower)
		hips.add(upper)
		return { side, upper, lower, sole, guard }
	})
	const torso = RIBS.clone()
	torso.rotation.order = 'YXZ'
	torso.position.y = 0.09
	hips.add(torso)
	const chest = CHEST.clone()
	torso.add(chest)
	const collar = NECK.clone()
	collar.position.set(0, 0.49, -0.018)
	const skull = HEAD.clone()
	skull.rotation.order = 'YXZ'
	skull.position.set(0, 0.092, 0.02)
	collar.add(skull)
	const crown = CROWN.clone()
	skull.add(crown)
	torso.add(collar)
	const eye = glow(skull, 0xff2307, 0.17, 0.03, 0.081, 0.13)
	const flare = glow(skull, 0xff2700, 0.36, 0.03, 0.081, 0.134)
	flare.scale.y = 0.014
	const gun = RIFLE.clone()
	gun.rotation.order = 'YXZ'
	torso.add(gun)
	const muzzle = new T.Object3D()
	muzzle.position.set(0, 0.012, 0.5)
	gun.add(muzzle)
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
	// Bind the hit volumes to the same joints that drive the rendered model.
	// Keep their centres in world coordinates between frames for pellet traces.
	const targets: {
		joint: T.Group
		local: T.Vector3
		center: T.Vector3
		radius: number
		zone: Zone
		damage: number
	}[] = []
	function targetOn(
		joint: T.Group,
		zone: Zone,
		y: number,
		radius: number,
		damage: number,
		z = 0,
	) {
		targets.push({
			joint,
			zone,
			local: new T.Vector3(0, y, z),
			center: new T.Vector3(),
			radius: radius * SENTINEL_SCALE,
			damage,
		})
	}
	targetOn(skull, 'head', 0.065, 0.14, 2.6, 0.012)
	targetOn(torso, 'chest', 0.34, 0.218, 1)
	targetOn(torso, 'chest', 0.12, 0.15, 1)
	targetOn(hips, 'chest', 0, 0.17, 1)
	for (const { upper, lower, fist, side } of arms) {
		const arm = side > 0 ? 'leftArm' : 'rightArm'
		targetOn(upper, arm, 0, 0.092, 0.8)
		for (const t of [0.33, 0.72, 1]) targetOn(upper, arm, -ARM * t, 0.078, 0.8)
		for (const t of [0.35, 0.7]) targetOn(lower, arm, -FOREARM * t, 0.067, 0.8)
		targetOn(fist, side > 0 ? 'leftHand' : 'rightHand', -0.045, 0.078, 0.8)
	}
	for (const { upper, lower, sole, side } of legs) {
		const leg = side > 0 ? 'leftLeg' : 'rightLeg'
		for (const t of [0.22, 0.55, 0.88]) {
			targetOn(upper, leg, -THIGH * t, 0.104, 0.7)
			targetOn(lower, leg, -SHIN * t, 0.097, 0.7)
		}
		targetOn(sole, leg, -0.035, 0.093, 0.7, 0.035)
	}
	const barrel = new T.Vector3()
	const pose = {
		height: 0.93,
		lean: 0,
		twist: 0,
		raise: 0,
		tilt: 0,
		look: 0,
		kick: 0,
		shoulder: -1,
	}
	let lastRounds = 0

	function update(sentinel: Sentinel, dt: number, time: number) {
		const { state, timer, travel, rounds } = sentinel
		const limp = limping(sentinel)
		const cycle = travel / (1.48 * SENTINEL_SCALE)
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
		if (limp && state === 'walk') {
			const weight = sentinel.broken.has('leftLeg') ? -1 : 1
			goal.height -= 0.045 * (1 + weight * Math.sin(phase))
			goal.twist += 0.14 * weight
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
		hips.position.y = pose.height
		hips.position.x = state === 'walk' ? Math.sin(phase) * 0.018 * pace : 0
		hips.rotation.y = -pose.twist * 0.5
		hips.rotation.z = state === 'walk' ? Math.sin(phase) * 0.026 * pace : 0
		torso.rotation.set(pose.lean - pose.kick * 0.028, pose.twist, 0)
		const jitter = Math.sin(time * 23) * 0.004
		skull.rotation.set(
			pose.look - pose.lean + pose.tilt * 0.6 + jitter,
			-pose.twist * 0.5 + (state === 'walk' ? Math.sin(time * 1.7) * 0.09 : 0),
			0,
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
			}
			if (
				state === 'walk' &&
				sentinel.broken.has(side > 0 ? 'leftLeg' : 'rightLeg')
			) {
				z *= 0.52
				y = ANKLE + (y - ANKLE) * 0.32
			}
			target.set(side * (HIP.x + spread), y - pose.height, z)
			bend(upper, lower, target, THIGH, SHIN, pole.set(side * 0.12, 0, 1))
			level(sole, upper, lower, roll)
		})

		// Carry low while walking. Brace the gun against the ribs to aim.
		const { raise } = pose
		const rightGrip = arms[0].upper.visible && arms[0].fist.visible
		pose.shoulder = T.MathUtils.damp(pose.shoulder, rightGrip ? -1 : 1, 12, dt)
		gun.position.set(
			pose.shoulder * T.MathUtils.lerp(0.03, 0.1, raise),
			T.MathUtils.lerp(0.18, 0.2, raise),
			T.MathUtils.lerp(0.29, 0.25, raise) - pose.kick * 0.035,
		)
		gun.rotation.set(
			T.MathUtils.lerp(0.5, pose.tilt - pose.lean, raise) - pose.kick * 0.035,
			T.MathUtils.lerp(-pose.shoulder * 0.62, -pose.twist, raise),
			T.MathUtils.lerp(-pose.shoulder * 0.18, 0, raise),
		)
		gun.updateMatrix()
		for (const { side, upper, lower, fist } of arms) {
			if (!upper.visible) continue
			if (!fist.visible) {
				target.set(side * 0.34, -0.06, 0.09)
				bend(upper, lower, target, ARM, FOREARM, pole.set(side * 0.2, 0, -1))
				continue
			}
			// The model faces +Z, so its right hand is on the negative X side.
			const trigger = side < 0 || !rightGrip
			if (trigger) grip.set(side * 0.022, -0.07, -0.085)
			else grip.set(0.028, -0.03, 0.17)
			target.copy(grip).applyMatrix4(gun.matrix)
			target.x += side * 0.035
			target.y += trigger ? 0.03 : -0.045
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
			fist.rotateX(trigger ? -0.35 : -1.15)
		}

		root.updateMatrixWorld(true)
		for (const { center, local, joint } of targets)
			center.copy(local).applyMatrix4(joint.matrixWorld)
		sentinel.targets = targets
		const alert = state === 'aim' || state === 'burst'
		sentinel.barrel =
			alert && raise > 0.9
				? barrel.setFromMatrixPosition(muzzle.matrixWorld)
				: undefined
		eye.scale.setScalar(alert ? 0.25 : 0.17)
		flare.scale.x = alert ? 0.72 : 0.36
	}
	const armor = {
		chest,
		head: crown,
		rightLeg: legs[0].guard,
		leftLeg: legs[1].guard,
	}
	const limbs = {
		head: { upper: collar },
		rightLeg: legs[0],
		leftLeg: legs[1],
		rightArm: arms[0],
		leftArm: arms[1],
	}
	return { root, update, armor, limbs, head: skull, gun }
}
