import * as T from 'three'
import { scanned } from './materials.ts'
import { box, combine, cylinder, line, ring } from './models.ts'

// One repeat covers about 12 cm. Offset neighbouring ribs for a twill weave.
function twill() {
	const size = 512
	const pixels = new Uint8Array(size * size * 4)
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const warp = Math.cos((x * Math.PI) / 4)
			const weft = Math.cos((y * Math.PI) / 4)
			const over = Math.sin(((x + y) * Math.PI) / 16)
			const fibre = T.MathUtils.seededRandom() - 0.5
			const wear =
				Math.sin(((x + 2 * y) * Math.PI) / 64) * Math.cos((y * Math.PI) / 32)
			const height =
				157 + 38 * (over > 0 ? warp : weft) + 22 * over + 48 * fibre + 13 * wear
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
const FABRIC = new T.MeshPhysicalMaterial({
	color: 0x626568,
	sheen: 0.38,
	sheenColor: 0x8c949d,
	sheenRoughness: 0.86,
	map: WEAVE,
	bumpMap: WEAVE,
	bumpScale: 0.00032,
	roughness: 0.88,
})
const CANVAS = FABRIC.clone()
CANVAS.color.setHex(0x6d6952)
CANVAS.sheenColor.setHex(0xafa384)
const LEATHER = new T.MeshStandardMaterial({
	...scanned('fabric_leather_01'),
	color: new T.Color(0.54, 1.06, 1.37),
	roughness: 0.92,
	normalScale: new T.Vector2(2.1, 2.1),
})
const GUARD = new T.MeshStandardMaterial({
	color: 0x414442,
	roughness: 0.76,
	roughnessMap: WEAVE,
	bumpMap: WEAVE,
	bumpScale: 0.00015,
})
const THREAD = new T.MeshStandardMaterial({ color: 0xb6a988, roughness: 1 })

// Cross-sections in millimetres, from the fingertip towards the wrist.
type Section = [
	z: number,
	x: number,
	y: number,
	widthRadius: number,
	heightRadius: number,
]

const SIDES = 40

function panel(
	parent: T.Group,
	material: T.Material,
	sections: Section[],
	leatherCut = 0,
) {
	const geometry = new T.BufferGeometry()
	const positions = []
	const uv = []
	const indices = []
	const leather = material === LEATHER
	const radius = Math.max(...sections.map((section) => section[3]))
	const repeats = Math.max(1, Math.round((2 * Math.PI * radius) / 120))
	for (const [j, [z, x, y, w, h]] of sections.entries()) {
		for (let i = 0; i <= SIDES; i++) {
			const a = (i * Math.PI * 2) / SIDES
			// Stagger folds around the joint so the compressed leather bunches on one side.
			const fold = leather
				? Math.sin(2 * a + leatherCut + z * 0.16) * Math.min(1, w / 15)
				: 0
			positions.push(
				(x + (w + 0.54 * fold) * Math.cos(a)) / 1000,
				(y + (h + 0.44 * fold) * Math.sin(a)) / 1000,
				(z + 1.4 * fold) / 1000,
			)
			// Sample a different cut on each finger, away from the seam in the scan.
			if (leather)
				uv.push(0.3 + (i / SIDES) * 0.65, z / 165 + leatherCut * 0.21)
			else uv.push((i / SIDES) * repeats + 0.12, z / 120)
			if (!i || !j) continue
			const k = j * (SIDES + 1) + i
			indices.push(k - SIDES - 2, k - SIDES - 1, k, k - SIDES - 2, k, k - 1)
		}
	}
	geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
	geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
	geometry.setIndex(indices)
	smoothPanel(geometry)
	parent.add(new T.Mesh(geometry, material))
	return geometry
}

function smoothPanel(geometry: T.BufferGeometry) {
	geometry.computeVertexNormals()
	// The two copies of the texture seam should catch the same highlights.
	const normal = geometry.attributes.normal
	const average = new T.Vector3()
	const other = new T.Vector3()
	for (let i = 0; i < normal.count; i += SIDES + 1) {
		average
			.fromBufferAttribute(normal, i)
			.add(other.fromBufferAttribute(normal, i + SIDES))
			.normalize()
		normal.setXYZ(i, average.x, average.y, average.z)
		normal.setXYZ(i + SIDES, average.x, average.y, average.z)
	}
}

function seam(
	group: T.Group,
	points: [number, number, number][],
	offset = -0.00115,
) {
	line(group, GUARD, points, 0.00093)
	const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
	const count = Math.floor(path.getLength() / 0.005)
	for (let i = 0; i < count; i++) {
		const start = path.getPointAt(i / count)
		const end = path.getPointAt((i + 0.68) / count)
		start.x += offset
		end.x += offset
		line(group, THREAD, [start.toArray(), end.toArray()], 0.00071)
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
				Math.min(z * 24, 1) +
			0.022 * Math.sin(z * 155 + 3 * Math.cos(a * 3 + z * 5))
		const offset =
			(Math.sin(a * 3 + z * 11) * 0.013 + Math.cos(a * 2 - z * 12) * 0.009) *
			Math.min(z * 14, 1)
		vertex.setXYZ(i, vertex.getX(i) * fold, vertex.getY(i) * fold, z + offset)
		uv.setX(i, uv.getX(i) * 1.14)
	}
	smoothPanel(geometry)
	// Follow the fabric folds with a double topstitched seam.
	for (const column of [10, 11]) {
		const points: [number, number, number][] = []
		for (let row = 2; row <= 62; row++) {
			const i = row * (SIDES + 1) + column
			points.push([
				vertex.getX(i) * 1.004,
				vertex.getY(i) * 1.004,
				vertex.getZ(i),
			])
		}
		seam(sleeve, points)
	}
	// Neoprene cuff, bound edges and a webbing closure.
	cylinder(sleeve, LEATHER, 0, 0, -0.021, 0.064, 0.063).rotation.x = Math.PI / 2
	for (const z of [-0.05, -0.04, -0.008, 0.007])
		ring(sleeve, GUARD, 0, 0, z, 0.064, 0.002)
	const band = cylinder(sleeve, FABRIC, 0, 0, -0.024, 0.066, 0.031, 64)
	band.rotation.x = Math.PI / 2
	const bandUv = band.geometry.attributes.uv
	for (let i = 0; i < bandUv.count; i++)
		bandUv.setXY(i, bandUv.getX(i) * 3, bandUv.getY(i) * 0.25)
	for (const z of [-0.035, -0.013])
		for (let i = 0; i < 60; i++) {
			const a = (i * Math.PI) / 30
			box(
				sleeve,
				THREAD,
				Math.cos(a) * 0.0662,
				Math.sin(a) * 0.0662,
				z,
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
	panel(
		digit,
		LEATHER,
		[
			[-25, 0, 0, 2, 2],
			[-16, 0, 0, 16, 15],
			[-1, 0, 0, 18, 19],
			[7, 0, 0, 17, 20],
			[23, 0, 1, 16, 18],
			[32, 0, 2, 15, 16],
			[38, 0, 2, 15, 16],
			[42, 0, 3, 15.8, 17],
			[45, 0, 3, 14.6, 15],
			[48, 0, 3, 15.7, 17],
			[51, 0, 3, 14.5, 15],
			[56, 0, 4, 15.6, 16],
			[62, 0, 4, 16, 17],
			[69, 0, 4, 16, 18],
			[77, 0, 6, 14, 14],
			[84, 0, 6, 1, 1],
		],
		index + 1,
	)
	// Flexible gusset between the leather palm and the moulded knuckle guard.
	panel(digit, FABRIC, [
		[1, -10, -6, 3, 5],
		[9, -11, -6, 6, 9],
		[24, -11, -5, 6, 10],
		[35, -10, -3, 6, 10],
		[44, -10, 0, 6, 9],
		[55, -10, 0, 6, 8],
		[66, -10, 0, 4, 5],
	])
	box(digit, GUARD, 0, -0.016, 0.018, 0.027, 0.014, 0.04, 0.006)
	for (const z of [0.009, 0.017, 0.025])
		box(digit, FABRIC, 0, -0.023, z, 0.022, 0.002, 0.003, 0.001)
	seam(digit, [
		[-0.017, 0.004, 0],
		[-0.0155, 0.003, 0.022],
		[-0.014, 0.006, 0.038],
		[-0.0146, 0.006, 0.055],
		[-0.016, 0.006, 0.068],
	])
	combine(digit)
	finger.add(digit)
	const tip = new T.Group()
	tip.position.set(0.069, 0.004, 0)
	const pad = new T.Group()
	pad.rotation.y = Math.PI / 2
	panel(
		pad,
		LEATHER,
		[
			[-12, 0, 0, 3, 4],
			[0, 0, 0, 16, 17],
			[19, 0, 0, 15, 16],
			[24, 0, 1, 13, 14],
			[27, 0, 2, 14, 14],
			[30, 0, 3, 13, 13],
			[35, 0, 5, 14, 14],
			[42, 0, 7, 14, 14],
			[49, 0, 8, 12.5, 12],
			[54, 0, 9, 9, 9],
			[57, 0, 10, 5, 5],
			[58, 0, 10, 0, 0],
		],
		index + 1.5,
	)
	panel(pad, GUARD, [
		[-8, 0, -7, 5, 6],
		[-3, 0, -8, 11, 11],
		[3, 0, -8, 14, 13],
		[12, 0, -9, 14, 12],
		[18, 0, -8, 13, 11],
		[22, 0, -6, 11, 9],
		[25, 0, -5, 5, 6],
	])
	for (const z of [0.004, 0.011, 0.018])
		box(pad, FABRIC, 0, -0.019, z, 0.017, 0.006, 0.003, 0.0014)
	seam(pad, [
		[-0.016, 0, 0.003],
		[-0.015, 0.001, 0.016],
		[-0.013, 0.003, 0.026],
		[-0.0138, 0.006, 0.038],
		[-0.0118, 0.009, 0.05],
		[0, 0.01, 0.057],
	])
	combine(pad)
	tip.add(pad)
	finger.add(tip)
	finger.scale.set(length, length, [1, 1.02, 0.96, 0.86][index])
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
		[33, -3, -3, 21, 20],
		[39, -3, -5, 22, 21],
		[43, -4, -7, 21, 21],
		[46, -4, -8, 20, 19],
		[50, -5, -10, 22, 21],
		[54, -6, -12, 21, 20],
		[58, -6, -14, 23, 23],
		[62, -7, -17, 22, 22],
		[67, -8, -20, 24, 26],
		[74, -9, -25, 26, 29],
		[86, -11, -36, 28, 34],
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
	// The rubber ribs wrap over the flex joint and tuck under the leather.
	for (const [z, x, y, r] of [
		[54, -6, -12, 21],
		[61, -7, -16, 22],
		[68, -8, -21, 25],
	]) {
		const arc: [number, number, number][] = []
		for (let i = -3; i <= 3; i++) {
			const a = i * 0.29
			const radius = Math.abs(i) === 3 ? r - 4 : r
			arc.push([
				(x + Math.sin(a) * radius) / 1000,
				(y + Math.cos(a) * radius) / 1000,
				z / 1000,
			])
		}
		line(hand, GUARD, arc, 0.0025)
	}
	seam(
		hand,
		[
			[0.017, 0.006, 0.012],
			[0.0175, 0.008, 0.026],
			[0.015, 0.003, 0.043],
			[0.015, -0.004, 0.058],
			[0.016, -0.02, 0.076],
			[0.016, -0.036, 0.092],
			[0.018, -0.056, 0.112],
			[0.015, -0.089, 0.143],
		],
		0.00115,
	)
	seam(
		hand,
		[
			[0.034, -0.077, 0.033],
			[0.037, -0.068, 0.051],
			[0.04, -0.07, 0.079],
			[0.04, -0.075, 0.105],
			[0.031, -0.084, 0.127],
			[0.023, -0.096, 0.152],
		],
		0.00115,
	)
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
			0.033 - i * 0.003,
			0.014,
			0.009,
			0.004,
		)
		for (const offset of [-0.002, 0.002]) {
			box(
				patch,
				FABRIC,
				0,
				0.019 - i * 0.019 + offset,
				0.0094,
				0.024 - i * 0.003,
				0.0013,
				0.0008,
				0.0004,
			)
		}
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
