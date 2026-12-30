import * as T from 'three'
import { scanned } from './materials.ts'
import { box, combine, cylinder, line, ring } from './models.ts'

// One repeat covers about 12 cm. Offset neighbouring ribs for a twill weave.
function twill() {
	const size = 512
	const pixels = new Uint8Array(size * size * 4)
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const warp = Math.cos((x * Math.PI) / 2)
			const weft = Math.cos((y * Math.PI) / 2)
			const over = Math.sin(((x + y) * Math.PI) / 8)
			const fibre = T.MathUtils.seededRandom() - 0.5
			const wear =
				Math.sin(((x + 2 * y) * Math.PI) / 64) * Math.cos((y * Math.PI) / 16)
			const height =
				172 + 37 * (over > 0 ? warp : weft) + 18 * over + 35 * fibre + 9 * wear
			const i = 4 * (y * size + x)
			pixels[i] = pixels[i + 1] = pixels[i + 2] = height
			pixels[i + 3] = 255
		}
	}
	const map = new T.DataTexture(pixels, size, size)
	map.wrapS = map.wrapT = T.RepeatWrapping
	map.magFilter = T.LinearFilter
	map.minFilter = T.LinearMipmapLinearFilter
	map.generateMipmaps = true
	map.anisotropy = 8
	map.needsUpdate = true
	return map
}

const WEAVE = twill()
const FABRIC = new T.MeshStandardMaterial({
	color: 0x515659,
	map: WEAVE,
	bumpMap: WEAVE,
	bumpScale: 0.00052,
	roughness: 0.88,
})
const CANVAS = FABRIC.clone()
CANVAS.color.setHex(0x625e49)
const LEATHER = new T.MeshStandardMaterial({
	...scanned('fabric_leather_01'),
	color: new T.Color(0.36, 0.78, 1.04),
	roughness: 0.83,
	normalScale: new T.Vector2(1.25, 1.25),
})
const GUARD = new T.MeshStandardMaterial({
	color: 0x2a2c2d,
	roughness: 0.53,
	bumpMap: WEAVE,
	bumpScale: 0.000075,
})
const THREAD = new T.MeshStandardMaterial({ color: 0xafa688, roughness: 1 })

// Cross-sections in millimetres, from the fingertip towards the wrist.
type Section = [
	z: number,
	x: number,
	y: number,
	widthRadius: number,
	heightRadius: number,
]

function panel(parent: T.Group, material: T.Material, sections: Section[]) {
	const geometry = new T.BufferGeometry()
	const positions = []
	const uv = []
	const indices = []
	const sides = 32
	for (const [j, [z, x, y, w, h]] of sections.entries()) {
		for (let i = 0; i <= sides; i++) {
			const a = (i * Math.PI * 2) / sides
			positions.push(
				(x + w * Math.cos(a)) / 1000,
				(y + h * Math.sin(a)) / 1000,
				z / 1000,
			)
			uv.push(i / sides + 0.12, z / 120)
			if (!i || !j) continue
			const k = j * (sides + 1) + i
			indices.push(k - sides - 2, k - sides - 1, k, k - sides - 2, k, k - 1)
		}
	}
	geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
	geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
	geometry.setIndex(indices)
	geometry.computeVertexNormals()
	parent.add(new T.Mesh(geometry, material))
	return geometry
}

function seam(group: T.Group, points: [number, number, number][]) {
	line(group, GUARD, points, 0.0012)
	const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
	const count = Math.floor(path.getLength() / 0.006)
	for (let i = 0; i < count; i++) {
		const start = path.getPointAt(i / count)
		const end = path.getPointAt((i + 0.58) / count)
		start.x -= 0.00115
		end.x -= 0.00115
		line(group, THREAD, [start.toArray(), end.toArray()], 0.00076)
	}
}

function forearm() {
	const sleeve = new T.Group()
	const folds: Section[] = []
	for (let i = 0; i <= 80; i++) {
		const z = i * 6
		const radius =
			59 +
			Math.min(z * 0.4, 8) +
			0.075 * z +
			3.7 * Math.sin(i * 0.49) +
			2 * Math.cos(i * 0.81)
		folds.push([z, 0, 0, radius, radius * 0.92])
	}
	const geometry = panel(sleeve, CANVAS, folds)
	const vertex = geometry.attributes.position
	const uv = geometry.attributes.uv
	for (let i = 0; i < vertex.count; i++) {
		const a = Math.atan2(vertex.getY(i), vertex.getX(i))
		const z = vertex.getZ(i)
		const fold =
			1 +
			(0.074 * Math.sin(a * 6 + z * 23) + 0.05 * Math.cos(a * 4 - z * 36)) *
				Math.min(z * 24, 1)
		const offset =
			(Math.sin(a * 3 + z * 11) * 0.013 + Math.cos(a * 2 - z * 12) * 0.009) *
			Math.min(z * 14, 1)
		vertex.setXYZ(i, vertex.getX(i) * fold, vertex.getY(i) * fold, z + offset)
		uv.setX(i, uv.getX(i) * 4)
	}
	geometry.computeVertexNormals()
	// Neoprene cuff, bound edges and a webbing closure.
	cylinder(sleeve, LEATHER, 0, 0, -0.021, 0.064, 0.063).rotation.x = Math.PI / 2
	for (const z of [-0.05, -0.04, -0.008, 0.007])
		ring(sleeve, GUARD, 0, 0, z, 0.064, 0.002)
	cylinder(sleeve, FABRIC, 0, 0, -0.024, 0.066, 0.031).rotation.x = Math.PI / 2
	for (let i = 0; i < 60; i++) {
		const a = (i * Math.PI) / 30
		box(
			sleeve,
			THREAD,
			Math.cos(a) * 0.066,
			Math.sin(a) * 0.066,
			-0.013,
			0.0014,
			0.0042,
			0.001,
		).rotation.z = a
	}
	const strap = new T.Group()
	strap.rotation.z = 0.12
	box(strap, GUARD, 0, 0.066, -0.024, 0.066, 0.012, 0.037, 0.005)
	box(strap, LEATHER, 0, 0.072, -0.024, 0.055, 0.006, 0.029, 0.002)
	for (let i = -2; i <= 2; i++)
		box(
			strap,
			GUARD,
			i * 0.007,
			0.075,
			-0.024,
			0.003,
			0.002,
			0.019,
			0.001,
		).rotation.y = -0.3
	for (const side of [-1, 1]) {
		for (let i = 0; i < 8; i++)
			box(
				strap,
				THREAD,
				-0.022 + i * 0.006,
				0.075,
				side * 0.011 - 0.024,
				0.0035,
				0.001,
				0.001,
			)
	}
	combine(strap)
	sleeve.add(strap)
	combine(sleeve)
	return sleeve
}

function finger(index: number) {
	const finger = new T.Group()
	finger.position.set(0.017, -0.093 - index * 0.002, 0.03 + index * 0.032)
	const length = [1, 1.055, 1, 0.87][index]
	const digit = new T.Group()
	digit.rotation.y = Math.PI / 2
	panel(digit, LEATHER, [
		[-25, 0, 0, 2, 2],
		[-16, 0, 0, 16, 15],
		[-1, 0, 0, 18, 19],
		[7, 0, 0, 17, 20],
		[23, 0, 1, 16, 18],
		[36, 0, 2, 16, 17],
		[40, 0, 3, 15, 16],
		[44, 0, 3, 16, 18],
		[49, 0, 3, 15, 16],
		[58, 0, 4, 16, 17],
		[69, 0, 4, 16, 18],
		[77, 0, 6, 14, 14],
		[84, 0, 6, 1, 1],
	])
	box(digit, GUARD, 0, -0.016, 0.018, 0.027, 0.014, 0.04, 0.006)
	for (const z of [0.009, 0.017, 0.025])
		box(digit, FABRIC, 0, -0.023, z, 0.022, 0.002, 0.003, 0.001)
	seam(digit, [
		[-0.017, 0, 0],
		[-0.016, 0, 0.022],
		[-0.016, 0.002, 0.038],
		[-0.016, 0.003, 0.055],
		[-0.016, 0.003, 0.068],
	])
	combine(digit)
	finger.add(digit)
	const tip = new T.Group()
	tip.position.set(0.069, 0.004, 0)
	const pad = new T.Group()
	pad.rotation.y = Math.PI / 2
	panel(pad, LEATHER, [
		[-12, 0, 0, 3, 4],
		[0, 0, 0, 16, 17],
		[19, 0, 0, 15, 16],
		[24, 0, 1, 14, 14],
		[38, 0, 5, 15, 15],
		[50, 0, 9, 13, 12],
		[56, 0, 10, 8, 8],
		[58, 0, 10, 0, 0],
	])
	panel(pad, GUARD, [
		[-6, 0, -7, 4, 6],
		[1, 0, -8, 13, 12],
		[12, 0, -9, 14, 12],
		[20, 0, -8, 12, 10],
		[23, 0, -6, 9, 7],
	])
	for (const z of [0.004, 0.011, 0.018])
		box(pad, FABRIC, 0, -0.019, z, 0.014, 0.004, 0.003, 0.001)
	line(
		pad,
		FABRIC,
		[
			[-0.014, 0, 0.003],
			[-0.014, 0.002, 0.026],
			[-0.015, 0.005, 0.038],
			[-0.012, 0.009, 0.05],
			[0, 0.01, 0.057],
		],
		0.0012,
	)
	combine(pad)
	tip.add(pad)
	finger.add(tip)
	finger.scale.setScalar(length)
	return { finger, tip }
}

export function makeGlove() {
	const hand = new T.Group()
	// The origin is the tip of the thumb. Its distal pad follows the primer.
	panel(hand, FABRIC, [
		[12, 0, -82, 0, 0],
		[17, 0, -82, 16, 18],
		[25, 1, -82, 31, 32],
		[44, 1, -80, 38, 38],
		[75, 0, -84, 43, 42],
		[104, -4, -89, 47, 45],
		[127, -13, -99, 47, 45],
		[152, -25, -110, 51, 46],
		[162, -29, -114, 52, 47],
		[166, -31, -117, 50, 45],
		[171, -32, -120, 52, 48],
		[185, -36, -127, 50, 45],
		[213, -51, -143, 28, 30],
	])
	panel(hand, LEATHER, [
		[0, 0, 0, 0.5, 0.5],
		[3, 0, 0, 11, 10],
		[10, -1, 0, 19, 17],
		[21, -2, -1, 22, 20],
		[39, -3, -5, 22, 21],
		[46, -4, -8, 20, 19],
		[50, -5, -10, 22, 21],
		[58, -6, -14, 23, 23],
		[74, -9, -25, 26, 29],
		[92, -12, -42, 29, 37],
		[112, -14, -65, 34, 41],
		[144, -22, -99, 38, 38],
		[168, -31, -119, 37, 35],
	])
	panel(hand, GUARD, [
		[3, -3, 5, 1, 1],
		[10, -4, 8, 15, 11],
		[19, -5, 10, 19, 13],
		[35, -6, 5, 19, 14],
		[42, -6, 3, 16, 12],
		[44, -6, 1, 8, 6],
	])
	for (let i = 0; i < 3; i++) {
		box(
			hand,
			GUARD,
			-0.007 - i * 0.002,
			0.009 - i * 0.0038,
			0.054 + i * 0.007,
			0.026,
			0.006,
			0.005,
			0.002,
		).rotation.set(0.51, 0, 0.11)
	}
	seam(hand, [
		[-0.019, 0, 0.011],
		[-0.024, -0.003, 0.027],
		[-0.025, -0.009, 0.046],
		[-0.03, -0.016, 0.059],
		[-0.036, -0.028, 0.076],
		[-0.042, -0.045, 0.094],
		[-0.049, -0.064, 0.112],
		[-0.06, -0.092, 0.143],
	])
	seam(hand, [
		[-0.035, -0.081, 0.044],
		[-0.044, -0.087, 0.078],
		[-0.052, -0.094, 0.106],
		[-0.063, -0.107, 0.128],
		[-0.075, -0.113, 0.154],
	])
	// Flexible reinforcement over the base of the thumb.
	const patch = new T.Group()
	patch.position.set(-0.026, -0.021, 0.104)
	patch.rotation.set(-0.78, -0.34, -0.05)
	box(patch, FABRIC, 0, 0, 0, 0.046, 0.067, 0.012, 0.007)
	for (let i = 0; i < 3; i++) {
		box(
			patch,
			GUARD,
			0,
			0.019 - i * 0.019,
			0.005,
			0.034 - i * 0.003,
			0.015,
			0.01,
			0.005,
		)
	}
	for (const side of [-1, 1]) {
		for (let i = 0; i < 10; i++)
			box(
				patch,
				THREAD,
				side * 0.02,
				0.027 - i * 0.006,
				0.0068,
				0.0012,
				0.0034,
				0.001,
			)
	}
	combine(patch)
	hand.add(patch)
	combine(hand)
	const fingers = Array.from({ length: 4 }, (_, i) => finger(i))
	for (const { finger } of fingers) hand.add(finger)
	const sleeve = forearm()
	return { hand, sleeve, fingers }
}
