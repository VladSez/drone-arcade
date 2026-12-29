import * as T from 'three'
import { bluedMetal, scanned, texture } from './materials.ts'
import { box, combine, cylinder, glow, ring } from './models.ts'

const ALLOY = bluedMetal(0xbab9ad, 0.39)
const IRON = bluedMetal(0x444b50, 0.47)
const RUBBER = new T.MeshStandardMaterial({
	...scanned('fabric_leather_01'),
	color: 0x383c3c,
	normalScale: new T.Vector2(0.23, 0.23),
	roughness: 0.86,
})

function enamel(color: T.Color) {
	return new T.MeshStandardMaterial({
		...scanned('rusty_metal_sheet'),
		color,
		normalScale: new T.Vector2(0.46, 0.46),
		roughness: 0.79,
		metalness: 0.22,
	})
}

/** Screen-printed markings wear away in flakes and fine drag marks. */
function print(
	width: number,
	height: number,
	paint: (ctx: CanvasRenderingContext2D) => void,
) {
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Equipment texture unavailable')
	paint(ctx)
	ctx.globalCompositeOperation = 'destination-out'
	ctx.fillStyle = '#0009'
	for (let i = 0; i < (width * height) / 95; i++) {
		const x = (i * 181.739) % width
		const y = (i * i * 0.9567) % height
		ctx.fillRect(x, y, i % 53 ? 1 + (i % 5) : 26, 1 + (i % 3))
	}
	const map = new T.CanvasTexture(canvas)
	map.colorSpace = T.SRGBColorSpace
	map.anisotropy = 8
	return new T.MeshStandardMaterial({
		map,
		alphaTest: 0.5,
		roughness: 0.76,
		bumpMap: texture('/materials/bluing.png'),
		bumpScale: 0.00015,
	})
}

function ammoLabel() {
	return print(768, 320, (ctx) => {
		ctx.fillStyle = '#212522'
		ctx.fillRect(0, 0, 768, 320)
		ctx.fillStyle = ctx.strokeStyle = '#f5e7c2'
		ctx.lineWidth = 6
		ctx.strokeRect(13, 13, 742, 294)
		for (let i = 0; i < 3; i++) {
			const x = 52 + i * 65
			ctx.fillRect(x, 58, 48, 132)
			ctx.fillRect(x, 198, 48, 27)
			ctx.fillRect(x - 5, 230, 58, 10)
		}
		ctx.font = '186px Anton'
		ctx.fillText('12 GA', 270, 211, 437)
		ctx.font = 'bold 36px monospace'
		ctx.fillText('BUCKSHOT  /  00   •   LOT 07', 45, 283, 674)
	})
}

export function makeAmmoCase() {
	const group = new T.Group()
	const orange = enamel(new T.Color(3.2, 0.59, 0.12))
	box(group, RUBBER, 0, -0.181, 0, 0.7, 0.056, 0.414, 0.018)
	box(group, orange, 0, -0.042, 0, 0.711, 0.276, 0.416, 0.026)
	box(group, RUBBER, 0, 0.095, 0, 0.736, 0.022, 0.433, 0.008)
	box(group, orange, 0, 0.146, 0, 0.738, 0.086, 0.436, 0.018)
	const ink = ammoLabel()
	const lid = new T.Mesh(new T.PlaneGeometry(0.414, 0.173), ink)
	lid.rotation.x = -Math.PI / 2
	lid.position.y = 0.19
	group.add(lid)
	for (const side of [-1, 1]) {
		const x = side * 0.27
		box(group, IRON, x, 0.187, 0, 0.061, 0.022, 0.426, 0.009)
		box(group, RUBBER, side * 0.36, -0.018, 0, 0.022, 0.09, 0.22, 0.01)
		box(group, ALLOY, side * 0.382, -0.018, 0, 0.024, 0.039, 0.19, 0.011)
		for (const z of [-0.08, 0.08])
			box(group, ALLOY, side * 0.37, -0.018, z, 0.04, 0.04, 0.025, 0.005)
		for (const face of [-1, 1]) {
			box(group, IRON, x, 0, face * 0.211, 0.065, 0.363, 0.028, 0.009)
			box(group, ALLOY, x, 0.043, face * 0.23, 0.076, 0.136, 0.019, 0.008)
			box(group, IRON, x, 0.045, face * 0.24, 0.045, 0.07, 0.009, 0.003)
			cylinder(
				group,
				ALLOY,
				x,
				0.114,
				face * 0.24,
				0.014,
				0.087,
				12,
			).rotation.z = Math.PI / 2
			for (const y of [-0.124, 0.152])
				cylinder(group, ALLOY, x, y, face * 0.227, 0.012, 0.008, 6).rotation.x =
					Math.PI / 2
		}
		const label = new T.Mesh(new T.PlaneGeometry(0.36, 0.15), ink)
		label.position.set(0, -0.033, side * 0.209)
		if (side < 0) label.rotation.y = Math.PI
		group.add(label)
	}
	combine(group)
	return group
}

function stationPlate(letter: string) {
	return print(512, 768, (ctx) => {
		ctx.fillStyle = '#172328'
		ctx.fillRect(0, 0, 512, 768)
		ctx.fillStyle = ctx.strokeStyle = '#ffefc9'
		ctx.lineWidth = 8
		ctx.strokeRect(17, 17, 478, 734)
		ctx.fillRect(18, 123, 476, 7)
		ctx.textAlign = 'center'
		ctx.font = '63px Anton'
		ctx.fillText('POWER', 256, 101)
		ctx.font = '491px Anton'
		ctx.fillText(letter, 256, 613, 406)
		ctx.font = 'bold 43px monospace'
		ctx.fillText('D07  /  400 V', 256, 710)
	})
}

export function makeStation(letter: string) {
	const group = new T.Group()
	const yellow = enamel(new T.Color(2.6, 1.65, 0.26))
	box(group, IRON, 0, 0, -0.36, 0.8, 1.23, 0.46, 0.03)
	box(group, yellow, 0, 0, -0.04, 1.04, 1.45, 0.32, 0.04)
	box(group, RUBBER, 0, 0, 0.119, 1, 1.4, 0.032, 0.014)
	box(group, yellow, 0, 0, 0.157, 1.02, 1.42, 0.063, 0.023)
	box(group, IRON, -0.176, 0.101, 0.2, 0.536, 0.798, 0.036, 0.012)
	const plate = new T.Mesh(
		new T.PlaneGeometry(0.516, 0.774),
		stationPlate(letter),
	)
	plate.position.set(-0.176, 0.101, 0.22)
	group.add(plate)
	for (const side of [-1, 1]) {
		cylinder(group, ALLOY, -0.508, side * 0.455, 0.125, 0.026, 0.193, 16)
		cylinder(group, IRON, side * 0.28, -1.08, -0.05, 0.038, 0.73, 16)
		cylinder(group, ALLOY, side * 0.28, -0.75, -0.05, 0.067, 0.115, 6)
		for (const y of [-0.637, 0, 0.637]) {
			cylinder(
				group,
				IRON,
				side * 0.459,
				y,
				0.19,
				0.021,
				0.008,
				16,
			).rotation.x = Math.PI / 2
			cylinder(group, ALLOY, side * 0.459, y, 0.2, 0.016, 0.014, 6).rotation.x =
				Math.PI / 2
		}
	}
	for (let i = 0; i < 5; i++) {
		const y = -0.59 + i * 0.05
		box(group, RUBBER, -0.175, y, 0.19, 0.45, 0.024, 0.01)
		box(
			group,
			yellow,
			-0.175,
			y + 0.013,
			0.202,
			0.47,
			0.027,
			0.031,
			0.009,
		).rotation.x = -0.4
	}
	const stripe = print(1024, 86, (ctx) => {
		ctx.fillStyle = '#22211d'
		ctx.transform(1, 0, -0.75, 1, 0, 0)
		for (let x = 0; x < 1100; x += 110) ctx.fillRect(x, 0, 55, 86)
	})
	const warning = new T.Mesh(new T.PlaneGeometry(0.82, 0.07), stripe)
	warning.position.set(0, 0.598, 0.19)
	group.add(warning)
	// Recessed disconnect with a sliding grip and an independent pilot lamp.
	box(group, IRON, 0.276, -0.19, 0.202, 0.263, 0.806, 0.059, 0.021)
	box(group, RUBBER, 0.276, -0.19, 0.232, 0.114, 0.65, 0.021, 0.01)
	for (const x of [0.193, 0.359])
		box(group, ALLOY, x, -0.19, 0.236, 0.012, 0.65, 0.015, 0.005)
	const handle = new T.Group()
	box(handle, ALLOY, 0, 0, 0.28, 0.083, 0.106, 0.13, 0.01)
	cylinder(
		handle,
		enamel(new T.Color(2.9, 0.11, 0.05)),
		0,
		0,
		0.355,
		0.05,
		0.25,
	).rotation.z = Math.PI / 2
	for (const side of [-1, 1])
		cylinder(handle, IRON, side * 0.127, 0, 0.355, 0.051, 0.02).rotation.z =
			Math.PI / 2
	handle.position.set(0.276, -0.417, 0)
	combine(handle)
	group.add(handle)
	cylinder(group, IRON, 0.276, 0.362, 0.224, 0.119, 0.085).rotation.x =
		Math.PI / 2
	ring(group, ALLOY, 0.276, 0.362, 0.267, 0.092, 0.013)
	const lens = new T.MeshBasicMaterial({ color: 0xff6712 })
	cylinder(group, lens, 0.276, 0.362, 0.268, 0.081, 0.023).rotation.x =
		Math.PI / 2
	combine(group)
	const light = new T.PointLight(0xff6712, 1.1, 3)
	light.position.set(0.276, 0.362, 0.55)
	group.add(light)
	const beacon = glow(group, 0xff6712, 0.91, 0.276, 0.362, 0.309)
	return { group, light, beacon, lens, handle }
}
