import * as T from 'three'
import { REST } from './handling.ts'
import { bluedMetal, texture, wornFinish } from './materials.ts'
import { box, combine, cylinder, line, ring, unwrap } from './models.ts'
import { BRASS, supportHand } from './shotgun.ts'
import type { RIFLES } from './simulation.ts'

// Phosphated steel, hard anodized alloy and glass-filled polymer.
const STEEL = wornFinish({
	color: 0x565c62,
	base: 0xd0cbbf,
	roughness: 0.4,
	metalness: 0.86,
	grain: 0.55,
	wear: 0.85,
})
const BLACK = wornFinish({
	color: 0x3d4144,
	base: 0xc0c0bc,
	roughness: 0.47,
	metalness: 0.7,
	grain: 0.8,
	wear: 0.75,
})
const POLYMER = wornFinish({
	color: 0x323436,
	base: 0x77797a,
	roughness: 0.72,
	metalness: 0,
	grain: 1.1,
	wear: 0.5,
})
const EDGE = bluedMetal(0x858782, 0.32)
// Oiled walnut under a thin, uneven varnish that has worn off the corners.
const WALNUT = new T.MeshPhysicalMaterial({
	map: texture('/materials/walnut_diffuse.jpg', 1, 1, true),
	bumpMap: texture('/materials/walnut_diffuse.jpg'),
	bumpScale: 0.35,
	roughness: 0.56,
	clearcoat: 0.42,
	clearcoatRoughness: 0.27,
})
const FINISHES = [STEEL, BLACK, POLYMER]
const INSET = new T.MeshStandardMaterial({ color: 0x090b0c })
const PAINT = new T.MeshStandardMaterial({ color: 0xc45123 })
const DOT = new T.MeshBasicMaterial({ color: new T.Color(5, 0.23, 0.025) })

type Rifle = (typeof RIFLES)[number]['weapon']

// Limit each piece to a single board, with the grain along the barrel.
function walnut(
	gun: T.Group,
	y: number,
	z: number,
	width: number,
	height: number,
	length: number,
) {
	const piece = box(gun, WALNUT, 0, y, z, width, height, length, 0.024)
	const { position, uv } = piece.geometry.attributes
	for (let i = 0; i < position.count; i++) {
		const across = position.getX(i) * 0.7 + position.getY(i)
		uv.setXY(i, (z + position.getZ(i)) * 2.6, 0.45 + across * 2.6)
	}
	return piece
}

function tube(
	gun: T.Group,
	material: T.Material,
	y: number,
	z: number,
	radius: number,
	length: number,
) {
	const part = cylinder(gun, material, 0, y, z, radius, length, 48)
	part.rotation.x = Math.PI / 2
	const uv = part.geometry.attributes.uv
	for (let i = 0; i < uv.count; i++)
		uv.setXY(i, uv.getY(i) * length * 4, uv.getX(i) * radius * 14)
	return part
}

function pin(gun: T.Group, x: number, y: number, z: number, r = 0.006) {
	cylinder(gun, STEEL, x, y, z, r, 0.005).rotation.z = Math.PI / 2
	cylinder(
		gun,
		INSET,
		x + Math.sign(x) * 0.0026,
		y,
		z,
		r * 0.49,
		0.001,
		6,
	).rotation.z = Math.PI / 2
}

/** Roll marks and selector labels on the left of the receiver. */
function engrave(
	gun: T.Group,
	lines: string[],
	x: number,
	y: number,
	z: number,
	width: number,
) {
	const canvas = document.createElement('canvas')
	canvas.width = 512
	canvas.height = 72 * lines.length
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Receiver markings unavailable')
	ctx.fillStyle = '#a9a89e'
	ctx.font = '600 52px "IBM Plex Mono", monospace'
	lines.forEach((text, i) => ctx.fillText(text, 6, 54 + i * 72, 500))
	const map = new T.CanvasTexture(canvas)
	map.colorSpace = T.SRGBColorSpace
	map.anisotropy = 8
	const label = new T.Mesh(
		new T.PlaneGeometry(width, (width * canvas.height) / 512),
		new T.MeshStandardMaterial({ map, alphaTest: 0.4, roughness: 0.6 }),
	)
	label.rotation.y = -Math.PI / 2
	label.position.set(x, y, z)
	gun.add(label)
}

/** Worn paint filled into the sight markings. */
function stamp(
	gun: T.Group,
	text: string,
	y: number,
	z: number,
	width: number,
) {
	const canvas = document.createElement('canvas')
	canvas.width = 512
	canvas.height = 128
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Sight markings unavailable')
	ctx.fillStyle = '#ccc6ae'
	ctx.font = 'bold 92px monospace'
	ctx.textAlign = 'center'
	ctx.fillText(text, 256, 98, 490)
	const map = new T.CanvasTexture(canvas)
	map.colorSpace = T.SRGBColorSpace
	map.anisotropy = 8
	const label = new T.Mesh(
		new T.PlaneGeometry(width, width / 4),
		new T.MeshStandardMaterial({ map, alphaTest: 0.45 }),
	)
	label.rotation.x = -Math.PI / 2
	label.position.set(0, y, z)
	gun.add(label)
}

function magazine(kind: Rifle) {
	const mag = new T.Group()
	const ak = kind === 'ak47'
	const finish = ak ? STEEL : POLYMER
	box(mag, finish, 0, -0.146, -0.107, 0.054, 0.218, 0.123, 0.009)
	for (const side of [-1, 1]) {
		for (let i = 0; i < 4; i++)
			box(
				mag,
				finish,
				side * 0.027,
				-0.15,
				-0.149 + i * 0.027,
				0.006,
				0.17,
				0.014,
				0.003,
			)
	}
	for (const y of [-0.245, -0.256])
		box(mag, BLACK, 0, y, -0.107, 0.06, 0.009, 0.134, 0.003)
	// The top round shows between the feed lips once the magazine is out.
	for (const side of [-1, 1])
		box(mag, STEEL, side * 0.02, -0.034, -0.1, 0.006, 0.016, 0.085, 0.002)
	const round = cylinder(mag, BRASS, 0.004, -0.032, -0.09, 0.0085, 0.07)
	round.rotation.x = Math.PI / 2
	const tip = new T.Mesh(new T.ConeGeometry(0.0062, 0.034, 20), EDGE)
	tip.rotation.x = -Math.PI / 2
	tip.position.set(0.004, -0.032, -0.142)
	mag.add(tip)
	for (const finish of FINISHES) unwrap(mag, finish)
	combine(mag)
	// Bend the ribs and floor plate along with the magazine body.
	for (const mesh of mag.children) {
		if (!(mesh instanceof T.Mesh)) continue
		const vertices = mesh.geometry.attributes.position
		const radius = ak ? 0.34 : 0.86
		for (let i = 0; i < vertices.count; i++) {
			const a = Math.min(0, vertices.getY(i) + 0.067) / radius
			const r = radius + vertices.getZ(i) + 0.107
			vertices.setY(i, Math.sin(a) * r - 0.067)
			vertices.setZ(i, Math.cos(a) * r - radius - 0.107)
		}
		mesh.geometry.computeVertexNormals()
	}
	return mag
}

function optic(gun: T.Group) {
	box(gun, BLACK, 0, 0.057, -0.035, 0.07, 0.021, 0.114, 0.005)
	for (const z of [-0.071, 0]) pin(gun, -0.037, 0.058, z, 0.009)
	const y = 0.092
	// Hollow housing leaves the world visible through the optic.
	const housing = new T.Mesh(
		new T.CylinderGeometry(0.034, 0.034, 0.116, 64, 1, true),
		BLACK,
	)
	housing.rotation.x = Math.PI / 2
	housing.position.set(0, y, -0.035)
	gun.add(housing)
	const lining = new T.Mesh(
		new T.CylinderGeometry(0.029, 0.029, 0.11, 64, 1, true),
		new T.MeshStandardMaterial({ color: 0x111518, side: T.BackSide }),
	)
	lining.rotation.copy(housing.rotation)
	lining.position.copy(housing.position)
	gun.add(lining)
	for (const z of [-0.091, 0.02]) {
		ring(gun, STEEL, 0, y, z, 0.032, 0.0045)
		ring(gun, BLACK, 0, y, z + 0.004, 0.029, 0.002)
		ring(gun, EDGE, 0, y, z + 0.0045, 0.033, 0.00055)
	}
	const glass = new T.Mesh(
		new T.CircleGeometry(0.028, 64),
		new T.MeshStandardMaterial({
			color: 0x287a84,
			transparent: true,
			opacity: 0.19,
			roughness: 0.16,
			metalness: 0.6,
			depthWrite: false,
		}),
	)
	glass.position.set(0, y, 0.018)
	gun.add(glass)
	cylinder(gun, DOT, 0, y, 0.019, 0.00145, 0.002).rotation.x = Math.PI / 2
	cylinder(gun, STEEL, 0, 0.129, -0.037, 0.016, 0.016)
	cylinder(gun, BLACK, 0, 0.138, -0.037, 0.015, 0.003)
	box(gun, INSET, 0, 0.14, -0.037, 0.021, 0.001, 0.003).rotation.y = -0.3
	cylinder(gun, BLACK, -0.036, y, -0.035, 0.021, 0.021).rotation.z = Math.PI / 2
	cylinder(gun, STEEL, -0.047, y, -0.035, 0.017, 0.003).rotation.z = Math.PI / 2
	for (let i = 0; i < 32; i++) {
		const a = (i * Math.PI) / 16
		box(
			gun,
			BLACK,
			-0.04,
			y + 0.021 * Math.cos(a),
			-0.035 + 0.021 * Math.sin(a),
			0.013,
			0.002,
			0.002,
		).rotation.x = a
	}
	box(gun, PAINT, -0.037, 0.107, -0.019, 0.01, 0.002, 0.003).rotation.x = 0.8
}

function m4(gun: T.Group) {
	tube(gun, BLACK, 0, 0.219, 0.029, 0.224)
	box(gun, POLYMER, 0, -0.025, 0.318, 0.078, 0.109, 0.219, 0.026)
	box(gun, POLYMER, 0, -0.061, 0.403, 0.076, 0.182, 0.047, 0.012).rotation.x =
		-0.12
	for (let i = 0; i < 8; i++)
		ring(gun, STEEL, 0, 0, 0.137 + i * 0.007, 0.03, 0.0021)
	box(gun, BLACK, 0, -0.026, -0.007, 0.07, 0.078, 0.29, 0.01)
	box(gun, STEEL, 0, -0.044, -0.109, 0.077, 0.082, 0.145, 0.008)
	tube(gun, STEEL, 0.007, -0.017, 0.034, 0.31)
	box(gun, BLACK, 0, 0.028, 0.14, 0.121, 0.018, 0.03, 0.006)
	for (const side of [-1, 1]) {
		for (let i = 0; i < 5; i++)
			box(
				gun,
				STEEL,
				side * 0.05,
				0.028,
				0.13 + i * 0.005,
				0.018,
				0.021,
				0.002,
				0.001,
			)
		pin(gun, side * 0.036, -0.029, 0.099)
		pin(gun, side * 0.039, -0.024, -0.131)
	}
	engrave(
		gun,
		['M4 CARBINE', 'CAL. 5.56 MM', 'DEPOT 07  W40712'],
		-0.0391,
		-0.045,
		-0.112,
		0.09,
	)
	engrave(gun, ['SAFE  SEMI  AUTO'], -0.0356, -0.006, 0.085, 0.062)
	// Selector lever, takedown pin and the fence around the magazine catch.
	cylinder(gun, STEEL, -0.038, -0.028, 0.076, 0.011, 0.008).rotation.z =
		Math.PI / 2
	box(gun, STEEL, -0.043, -0.026, 0.064, 0.005, 0.009, 0.034, 0.002)
	cylinder(gun, STEEL, -0.039, -0.052, -0.022, 0.009, 0.008).rotation.z =
		Math.PI / 2
	box(gun, BLACK, -0.036, -0.04, -0.021, 0.006, 0.004, 0.03, 0.0015)
	// Gap between the upper and lower receivers.
	for (const side of [-1, 1])
		box(gun, INSET, side * 0.0351, -0.012, 0.03, 0.0006, 0.0016, 0.2)
	box(gun, STEEL, -0.041, 0.002, -0.038, 0.008, 0.036, 0.021, 0.003)
	for (let i = 0; i < 6; i++)
		box(gun, BLACK, -0.046, 0.002 + i * 0.003, -0.038, 0.003, 0.0015, 0.018)
	tube(gun, BLACK, 0, -0.374, 0.046, 0.409)
	for (const z of [-0.174, -0.569]) tube(gun, STEEL, 0, z, 0.05, 0.026)
	box(gun, BLACK, 0, 0.04, -0.221, 0.042, 0.01, 0.694, 0.002)
	for (let i = 0; i < 35; i++) {
		const z = 0.118 - i * 0.0198
		box(gun, STEEL, 0, 0.046, z, 0.054, 0.009, 0.012, 0.0016)
		if (i > 15)
			for (const side of [-1, 1]) {
				box(gun, STEEL, side * 0.044, 0, z, 0.012, 0.051, 0.012, 0.002)
				box(
					gun,
					INSET,
					side * 0.029,
					0.034,
					z,
					0.017,
					0.004,
					0.011,
					0.002,
				).rotation.z = -side * 0.78
			}
	}
	stamp(gun, 'T 02', 0.0507, 0.098, 0.038)
	stamp(gun, 'T 04', 0.0507, 0.058, 0.038)
	optic(gun)
	for (const side of [-1, 1])
		box(
			gun,
			BLACK,
			0,
			0.039,
			-0.62 + side * 0.022,
			0.021,
			0.081,
			0.014,
			0.003,
		).rotation.x = -side * 0.47
	box(gun, STEEL, 0, 0.072, -0.62, 0.037, 0.015, 0.032, 0.003)
	cylinder(gun, BLACK, 0, 0.081, -0.62, 0.003, 0.014)
	for (const side of [-1, 1])
		box(
			gun,
			BLACK,
			side * 0.017,
			0.083,
			-0.62,
			0.005,
			0.031,
			0.025,
			0.002,
		).rotation.z = -side * 0.22
}

function ak47(gun: T.Group) {
	walnut(gun, -0.04, 0.267, 0.076, 0.103, 0.33).rotation.x = 0.17
	box(gun, STEEL, 0, -0.016, -0.013, 0.075, 0.099, 0.358, 0.009)
	tube(gun, STEEL, 0.025, -0.009, 0.037, 0.341)
	for (const z of [0.147, 0.113, 0.082, 0.051, -0.133]) {
		ring(gun, BLACK, 0, 0.025, z, 0.036, 0.003)
		ring(gun, STEEL, 0, 0.025, z - 0.003, 0.037, 0.002)
	}
	box(gun, BLACK, 0, 0.036, 0.162, 0.039, 0.031, 0.03, 0.006)
	box(gun, STEEL, 0, 0.037, 0.177, 0.026, 0.021, 0.02, 0.003)
	for (let i = 0; i < 5; i++)
		box(gun, BLACK, 0, 0.03 + i * 0.003, 0.187, 0.021, 0.001, 0.002)
	for (const side of [-1, 1]) {
		for (const z of [-0.141, -0.118, 0.081, 0.137])
			pin(gun, side * 0.038, -0.016, z)
		box(gun, BLACK, side * 0.037, -0.045, -0.092, 0.005, 0.017, 0.061, 0.002)
	}
	engrave(gun, ['1962  AB 4071', '7.62×39'], -0.0378, -0.005, 0.03, 0.07)
	// Pressed dimple above the magazine and the side rail for optics.
	box(gun, STEEL, -0.039, -0.034, 0.075, 0.006, 0.022, 0.1, 0.002)
	for (const z of [0.04, 0.075, 0.11]) pin(gun, -0.043, -0.034, z, 0.005)
	box(gun, BLACK, 0, 0.038, -0.201, 0.066, 0.056, 0.103, 0.009)
	box(gun, STEEL, 0, 0.069, -0.188, 0.045, 0.015, 0.156, 0.003)
	box(gun, BLACK, 0, 0.078, -0.182, 0.059, 0.008, 0.039, 0.002)
	for (const side of [-1, 1]) {
		box(gun, STEEL, side * 0.018, 0.084, -0.12, 0.023, 0.019, 0.016, 0.002)
		box(gun, EDGE, side * 0.018, 0.093, -0.12, 0.022, 0.001, 0.011)
		box(gun, PAINT, side * 0.013, 0.087, -0.1115, 0.004, 0.003, 0.001)
		for (let i = 0; i < 7; i++)
			box(
				gun,
				EDGE,
				side * 0.016,
				0.0766,
				-0.194 - i * 0.009,
				0.009,
				0.0005,
				0.0013,
			)
	}
	stamp(gun, '3   2', 0.0822, -0.186, 0.043)
	stamp(gun, '1   П', 0.0768, -0.146, 0.036)
	walnut(gun, -0.016, -0.408, 0.092, 0.081, 0.325)
	walnut(gun, 0.038, -0.409, 0.076, 0.053, 0.287)
	for (const z of [-0.257, -0.547])
		box(gun, BLACK, 0, 0.037, z, 0.079, 0.057, 0.022, 0.014)
	for (const side of [-1, 1])
		for (let i = 0; i < 5; i++)
			box(
				gun,
				INSET,
				side * 0.04,
				0.017,
				-0.302 - i * 0.05,
				0.012,
				0.012,
				0.032,
				0.005,
			)
	tube(gun, STEEL, 0.038, -0.581, 0.017, 0.082)
	tube(gun, BLACK, 0.038, -0.573, 0.02, 0.015)
	box(gun, BLACK, 0, 0.02, -0.621, 0.03, 0.067, 0.031, 0.005).rotation.x = -0.66
	box(gun, STEEL, 0, 0.033, -0.738, 0.024, 0.081, 0.043, 0.006)
	ring(gun, BLACK, 0, 0.091, -0.738, 0.023, 0.004)
	cylinder(gun, BLACK, 0, 0.081, -0.738, 0.003, 0.022)
	box(gun, DOT, 0, 0.091, -0.734, 0.004, 0.003, 0.002)
}

export function makeRifle(kind: Rifle) {
	const gun = new T.Group()
	if (kind === 'm4') m4(gun)
	else ak47(gun)
	tube(gun, STEEL, 0, -0.507, 0.016, 0.602)
	tube(gun, BLACK, 0, -0.805, 0.021, 0.071)
	for (let i = 0; i < 3; i++)
		ring(gun, STEEL, 0, 0, -0.78 - i * 0.021, 0.021, 0.0016)
	cylinder(gun, INSET, 0, 0, -0.841, 0.011, 0.002).rotation.x = Math.PI / 2
	box(gun, POLYMER, 0, -0.115, 0.09, 0.055, 0.163, 0.069, 0.011).rotation.x =
		-0.32
	line(
		gun,
		BLACK,
		[
			[0, -0.053, -0.046],
			[0, -0.108, -0.025],
			[0, -0.107, 0.05],
			[0, -0.056, 0.065],
		],
		0.005,
	)
	box(gun, STEEL, 0, -0.08, 0.024, 0.012, 0.043, 0.013, 0.003).rotation.x =
		-0.26
	for (const finish of FINISHES) unwrap(gun, finish)
	combine(gun)
	const mag = magazine(kind)
	const action = new T.Group()
	if (kind === 'ak47') {
		// The charging handle is part of the bolt carrier, so it cycles with it.
		box(action, STEEL, 0.036, 0.022, -0.05, 0.014, 0.02, 0.08, 0.003)
		const handle = cylinder(action, STEEL, 0.056, 0.024, -0.075, 0.007, 0.042)
		handle.rotation.z = Math.PI / 2
		cylinder(action, STEEL, 0.077, 0.024, -0.075, 0.009, 0.006).rotation.z =
			Math.PI / 2
	} else box(action, STEEL, -0.047, 0.004, -0.038, 0.005, 0.024, 0.018, 0.002)
	unwrap(action, STEEL)
	combine(action)
	gun.add(mag, action)
	const pickup = new T.Group()
	const display = gun.clone()
	display.rotation.y = Math.PI / 2
	display.position.set(0.21, 0.32, 0)
	pickup.add(display)
	box(pickup, BLACK, 0, -0.02, 0, 1.25, 0.045, 0.32, 0.014)
	for (const x of [-0.29, 0.49]) {
		box(pickup, STEEL, x, 0.126, 0, 0.045, 0.26, 0.12, 0.006)
		for (const side of [-1, 1]) {
			box(pickup, PAINT, x, 0.29, side * 0.06, 0.05, 0.095, 0.025, 0.005)
			box(pickup, PAINT, x, -0.019, side * 0.16, 0.19, 0.03, 0.005)
		}
	}
	combine(pickup)
	const hand = new T.Group()
	supportHand(hand)
	combine(hand)
	// Turn the hand about its palm.
	const [x, y, z] = REST
	for (const part of hand.children) part.position.sub(new T.Vector3(x, y, z))
	gun.add(hand)
	return { gun, mag, hand, action, pickup }
}

export function makeBrass() {
	const casing = new T.Group()
	cylinder(casing, BRASS, 0, 0, 0, 0.009, 0.048)
	cylinder(casing, BRASS, 0, -0.025, 0, 0.01, 0.003)
	cylinder(casing, BRASS, 0, 0.026, 0, 0.006, 0.009)
	cylinder(casing, INSET, 0, 0.031, 0, 0.005, 0.001)
	combine(casing)
	return casing
}
