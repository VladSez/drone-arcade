import { prepare, type Cut } from './shatter.ts'
import * as T from 'three'
import { box, cylinder, combine, glow, line, ring } from './models.ts'
import { bluedMetal, scanned } from './materials.ts'

export const GRAPHITE = bluedMetal(0x41494b, 0.41)
export const FRAME = bluedMetal(0x8c9395, 0.36)
export const SLEEVE = new T.MeshStandardMaterial({
	color: 0x101213,
	roughness: 0.7,
})
export const ENAMEL = new T.MeshStandardMaterial({
	...scanned('rusty_metal_sheet'),
	color: new T.Color(2.4, 2.1, 1.66),
	roughness: 0.84,
	metalness: 0.28,
})
export const COPPER = new T.MeshStandardMaterial({
	color: 0xb45a2f,
	roughness: 0.36,
	metalness: 0.74,
})
export const ORANGE = new T.MeshStandardMaterial({
	...scanned('rusty_metal_sheet'),
	color: new T.Color(3.2, 0.52, 0.06),
	roughness: 0.74,
})
export const RED = new T.MeshBasicMaterial({
	color: new T.Color(3.9, 0.015, 0.001),
})

function fan(frame: T.Group, x: number, z: number) {
	const profile = [
		[0.46, -0.085],
		[0.479, -0.074],
		[0.48, 0.058],
		[0.47, 0.085],
		[0.433, 0.085],
		[0.421, 0.052],
		[0.428, -0.078],
		[0.46, -0.085],
	]
	const duct = new T.Mesh(
		new T.LatheGeometry(
			profile.map(([r, y]) => new T.Vector2(r, y)),
			48,
		),
		GRAPHITE,
	)
	duct.position.set(x, 0.073, z)
	frame.add(duct)
	for (const y of [0.006, 0.147])
		ring(frame, FRAME, x, y, z, 0.472, 0.009).rotation.x = Math.PI / 2
	for (let i = 0; i < 3; i++) {
		const angle = (Math.PI * 2 * i) / 3 + 0.26
		const strip = new T.Mesh(
			new T.CylinderGeometry(0.482, 0.482, 0.127, 14, 1, true, angle, 0.56),
			ENAMEL,
		)
		strip.position.set(x, 0.074, z)
		frame.add(strip)
		const band = new T.Mesh(
			new T.CylinderGeometry(
				0.484,
				0.484,
				0.129,
				5,
				1,
				true,
				angle + 0.18,
				0.135,
			),
			ORANGE,
		)
		band.position.copy(strip.position)
		frame.add(band)
		box(
			frame,
			GRAPHITE,
			x + 0.25 * Math.sin(angle),
			-0.012,
			z + 0.25 * Math.cos(angle),
			0.033,
			0.036,
			0.4,
		).rotation.y = angle
	}
	cylinder(frame, SLEEVE, x, 0.016, z, 0.105, 0.174)
	cylinder(frame, COPPER, x, 0.036, z, 0.106, 0.064)
	for (let i = 0; i < 12; i++) {
		const angle = (i * Math.PI) / 6
		box(
			frame,
			GRAPHITE,
			x + 0.106 * Math.sin(angle),
			0.033,
			z + 0.106 * Math.cos(angle),
			0.026,
			0.08,
			0.012,
		).rotation.y = angle
	}
	cylinder(frame, FRAME, x, 0.095, z, 0.092, 0.032)
	cylinder(frame, GRAPHITE, x, 0.135, z, 0.055, 0.055, 6)
	cylinder(frame, FRAME, x, 0.157, z, 0.024, 0.029)
}

function hull() {
	const frame = new T.Group()
	box(frame, GRAPHITE, 0, 0, 0, 0.699, 0.39, 0.78, 0.109)
	box(frame, SLEEVE, 0, 0.167, -0.036, 0.76, 0.128, 0.86, 0.06)
	box(frame, ENAMEL, 0, 0.226, 0.003, 0.55, 0.124, 0.855, 0.057).rotation.x =
		0.075
	box(frame, ORANGE, 0, 0.29, -0.005, 0.091, 0.005, 0.754).rotation.x = 0.075
	for (const side of [-1, 1]) {
		box(
			frame,
			ENAMEL,
			side * 0.315,
			0.084,
			0.295,
			0.19,
			0.28,
			0.294,
			0.046,
		).rotation.z = -side * 0.33
		box(
			frame,
			ORANGE,
			side * 0.315,
			0.095,
			0.444,
			0.087,
			0.05,
			0.009,
		).rotation.z = -side * 0.33
		box(frame, FRAME, side * 0.294, -0.162, -0.013, 0.09, 0.089, 0.701, 0.018)
		for (let i = 0; i < 6; i++)
			box(
				frame,
				SLEEVE,
				side * 0.149,
				0.299,
				-0.34 + i * 0.046,
				0.106,
				0.025,
				0.02,
			).rotation.x = 0.075
		for (const end of [-1, 1]) {
			const x = side * 0.778
			const z = end * 0.572

			const angle = -0.64 * side * end
			box(
				frame,
				GRAPHITE,
				x * 0.65,
				-0.072,
				z * 0.65,
				0.75,
				0.084,
				0.144,
				0.024,
			).rotation.y = angle
			box(
				frame,
				FRAME,
				x * 0.65,
				-0.117,
				z * 0.65,
				0.677,
				0.018,
				0.104,
			).rotation.y = angle
			line(
				frame,
				COPPER,
				[
					[side * 0.27, -0.015, end * 0.238],
					[x * 0.65, -0.149, z * 0.72],
					[x, -0.06, z],
				],
				0.012,
			)
			line(
				frame,
				SLEEVE,
				[
					[side * 0.275, 0.012, end * 0.245],
					[x * 0.65, -0.166, z * 0.65],
					[x, -0.06, z],
				],
				0.018,
			)
			cylinder(
				frame,
				FRAME,
				side * 0.213,
				0.291 - end * 0.021,
				end * 0.272,
				0.022,
				0.014,
				6,
			)
		}
		line(
			frame,
			SLEEVE,
			[
				[side * 0.25, -0.11, 0.38],
				[side * 0.34, -0.32, 0.256],
				[side * 0.38, -0.332, -0.154],
				[side * 0.258, -0.137, -0.282],
			],
			0.021,
		)
		line(
			frame,
			COPPER,
			[
				[side * 0.22, -0.064, 0.36],
				[side * 0.285, -0.224, 0.412],
				[side * 0.159, -0.239, 0.443],
			],
			0.011,
		)
		line(
			frame,
			GRAPHITE,
			[
				[side * 0.215, 0.24, -0.33],
				[side * 0.272, 0.33, -0.399],
				[side * 0.41, 0.453, -0.557],
			],
			0.012,
		)
	}
	for (const [z, r, d, material] of [
		[0.396, 0.23, 0.186, GRAPHITE],
		[0.48, 0.19, 0.082, FRAME],
		[0.507, 0.165, 0.086, SLEEVE],
		[0.546, 0.122, 0.021, GRAPHITE],
		[0.556, 0.082, 0.016, RED],
	] as const)
		cylinder(frame, material, 0, -0.064, z, r, d, 48).rotation.x = Math.PI / 2
	for (const [r, z, mat] of [
		[0.205, 0.486, FRAME],
		[0.172, 0.525, COPPER],
		[0.142, 0.55, FRAME],
		[0.108, 0.556, RED],
		[0.088, 0.563, FRAME],
	] as const)
		ring(frame, mat, 0, -0.064, z, r, 0.007)
	for (let i = 0; i < 12; i++) {
		const angle = (i * Math.PI) / 6
		cylinder(
			frame,
			GRAPHITE,
			0.18 * Math.sin(angle),
			-0.064 + 0.18 * Math.cos(angle),
			0.525,
			0.011,
			0.018,
			6,
		).rotation.x = Math.PI / 2
	}
	cylinder(frame, GRAPHITE, 0, -0.064, 0.567, 0.071, 0.011).rotation.x =
		Math.PI / 2
	ring(frame, COPPER, 0, -0.064, 0.574, 0.057, 0.0035)
	for (let i = 0; i < 8; i++) {
		const angle = (i * Math.PI) / 4
		cylinder(
			frame,
			RED,
			0.091 * Math.cos(angle),
			-0.064 + 0.091 * Math.sin(angle),
			0.567,
			0.007,
			0.012,
			8,
		).rotation.x = Math.PI / 2
	}
	const lens = new T.Mesh(
		new T.SphereGeometry(0.041, 24, 16),
		new T.MeshBasicMaterial({ color: new T.Color(7, 0.5, 0.085) }),
	)
	lens.position.set(0, -0.064, 0.581)
	lens.scale.z = 0.49
	frame.add(lens)
	combine(frame)
	return frame
}

function rotor() {
	const blades = new T.Group()
	const material = new T.MeshStandardMaterial({
		color: 0x282825,
		transparent: true,
		opacity: 0.46,
		side: T.DoubleSide,
		depthWrite: false,
	})
	for (let i = 0; i < 3; i++) {
		const angle = (i * Math.PI * 2) / 3
		const blade = box(
			blades,
			material,
			0.237 * Math.sin(angle),
			0,
			0.237 * Math.cos(angle),
			0.064,
			0.009,
			0.337,
			0.004,
		)
		blade.rotation.set(0, angle, 0.22, 'YXZ')
	}
	combine(blades)
	const blur = new T.Mesh(
		new T.RingGeometry(0.094, 0.407, 40),
		new T.MeshBasicMaterial({
			transparent: true,
			opacity: 0.19,
			depthWrite: false,
			color: 0x463c32,
			side: T.DoubleSide,
		}),
	)
	blur.rotation.x = Math.PI / 2
	blades.add(blur)
	return blades
}

const FRAME_MODEL = hull()
const FAN_MODEL = rotor()
const DUCT = new T.Group()
fan(DUCT, 0, 0)
combine(DUCT)

/** The core and four arms come apart, and every fan snaps into quarters. */
export const DRONE_CUTS: Record<'hull' | 'fan', Cut> = {
	hull: {
		sections: 5,
		at: ({ x, z }) =>
			Math.abs(x) < 0.27 ? 0 : 1 + Number(x > 0) + 2 * Number(z > 0),
	},
	fan: {
		sections: 4,
		at: ({ x, z }) => Number(x + z * 0.4 > 0) + 2 * Number(z - x * 0.4 > 0),
	},
}
prepare(FRAME_MODEL, DRONE_CUTS.hull)
prepare(DUCT, DRONE_CUTS.fan)
prepare(FAN_MODEL, DRONE_CUTS.fan)

/** Share geometry and textures across the swarm. Each rotor can spin independently. */
export function makeDrone() {
	const body = FRAME_MODEL.clone()
	const blades: T.Group[] = []
	const fans: T.Group[] = []
	for (const side of [-1, 1]) {
		for (const end of [-1, 1]) {
			const prop = FAN_MODEL.clone()
			const duct = DUCT.clone()
			duct.position.set(side * 0.778, 0, end * 0.572)
			prop.position.y = 0.102
			duct.add(prop)
			body.add(duct)
			fans.push(duct)
			blades.push(prop)
		}
	}
	const eye = glow(body, 0xff2307, 0.84, 0, -0.064, 0.606)
	const flare = glow(body, 0xff2700, 1.27, 0, -0.064, 0.617)
	flare.scale.y = 0.047
	return { body, blades, eye, flare, fans }
}
