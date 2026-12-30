import * as T from 'three'
import { bluedMetal, scanned, texture } from './materials.ts'
import { box, cylinder, combine, ring } from './models.ts'

const STEEL = bluedMetal(0x596068, 0.39)
const PARKERIZED = bluedMetal(0x46494b, 0.54)
const ALLOY = bluedMetal(0x94948c, 0.34)
const RUBBER = new T.MeshStandardMaterial({
	color: 0x303134,
	bumpMap: texture('materials/bluing.png'),
	bumpScale: 0.00057,
	roughness: 0.86,
})

// A round barrel has no exposed bevels along its length. Give it a continuous
// oxide finish with fine lengthwise grinding marks under the reflections.
const BARREL = new T.MeshStandardMaterial({
	map: texture('materials/bluing.png'),
	color: new T.Color(0.49, 0.56, 0.64),
	metalness: 0.88,
	roughness: 0.32,
	envMapIntensity: 1.85,
	bumpMap: texture('materials/bluing.png', 0.8, 2),
	bumpScale: 0.00053,
})
const BRASS = new T.MeshStandardMaterial({
	map: texture('materials/bluing.png'),
	color: new T.Color(3.2, 1.81, 0.56),
	roughness: 0.295,
	metalness: 0.94,
	envMapIntensity: 1.72,
	bumpMap: texture('materials/bluing.png', 1, 2.5),
	bumpScale: 0.00019,
})

// Extruded ridges run the length of the plastic hull. Fade them at the crimp.
function shellRibs() {
	const canvas = document.createElement('canvas')
	canvas.width = 512
	canvas.height = 256
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Shell texture unavailable')
	ctx.fillStyle = '#aaa'
	ctx.fillRect(0, 0, 512, 256)
	const ridge = ctx.createLinearGradient(0, 0, 0, 256)
	ridge.addColorStop(0, '#bbb')
	ridge.addColorStop(0.25, '#eee')
	ridge.addColorStop(0.91, '#eee')
	ridge.addColorStop(1, '#aaa')
	ctx.fillStyle = ridge
	for (let x = 0; x < 512; x += 8) ctx.fillRect(x, 0, 5, 256)
	const map = new T.CanvasTexture(canvas)
	map.anisotropy = 8
	return map
}

const RIBS = shellRibs()
const RED = new T.MeshStandardMaterial({
	color: 0xaf271a,
	map: RIBS,
	bumpMap: RIBS,
	bumpScale: 0.00016,
	roughness: 0.58,
	roughnessMap: RIBS,
})
const CRIMP = new T.MeshStandardMaterial({ color: 0x912013, roughness: 0.53 })
const TRITIUM = new T.MeshBasicMaterial({ color: new T.Color(3, 0.55, 0.067) })

function shellStamp() {
	const canvas = document.createElement('canvas')
	canvas.width = canvas.height = 256
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Shell texture unavailable')
	ctx.translate(128, 128)
	ctx.fillStyle = '#c9c9c9'
	ctx.beginPath()
	ctx.arc(0, 0, 111, 0, 2 * Math.PI)
	ctx.arc(0, 0, 49, 0, 2 * Math.PI, true)
	ctx.fill()
	ctx.fillStyle = '#121212'
	ctx.textAlign = 'center'
	ctx.font = 'bold 36px Arial'
	const stamp = '12  •  DEPOT  •  12  •  '
	for (const ch of stamp) {
		ctx.fillText(ch, 0, -72)
		ctx.rotate((Math.PI * 2) / stamp.length)
	}
	const map = new T.CanvasTexture(canvas)
	map.anisotropy = 8
	const face = BRASS.clone()
	face.map = map
	face.color.setRGB(0.73, 0.44, 0.19)
	face.alphaTest = 0.5
	face.bumpMap = map
	face.bumpScale = 0.00095
	return face
}

/** Local origin at the primer so the thumb can track the brass rim. */
function makeShell() {
	const shell = new T.Group()
	cylinder(shell, RED, 0, -0.048, 0, 0.016, 0.08)
	cylinder(shell, CRIMP, 0, -0.088, 0, 0.015, 0.0009)
	ring(shell, CRIMP, 0, -0.088, 0, 0.0146, 0.0014).rotation.x = Math.PI / 2
	for (let i = 0; i < 4; i++)
		box(shell, RUBBER, 0, -0.0885, 0, 0.026, 0.0003, 0.00065).rotation.y =
			(i * Math.PI) / 4
	cylinder(shell, BRASS, 0, -0.01, 0, 0.0163, 0.02)
	for (const y of [-0.019, -0.0035])
		ring(shell, BRASS, 0, y, 0, 0.0161, 0.00039).rotation.x = Math.PI / 2
	cylinder(shell, BRASS, 0, 0, 0, 0.0178, 0.0026, 48)
	ring(shell, BRASS, 0, 0.001, 0, 0.0164, 0.00076).rotation.x = Math.PI / 2
	ring(shell, RUBBER, 0, 0.001, 0, 0.0059, 0.00065).rotation.x = Math.PI / 2
	cylinder(shell, ALLOY, 0, 0.0013, 0, 0.0054, 0.0006)
	cylinder(shell, BRASS, 0, 0.0016, 0, 0.0037, 0.00045)
	const headstamp = new T.Mesh(new T.PlaneGeometry(0.032, 0.032), shellStamp())
	headstamp.rotation.x = -Math.PI / 2
	headstamp.position.set(0, 0.0014, 0)
	shell.add(headstamp)
	combine(shell)
	return shell
}

function sideSaddle(gun: T.Group) {
	const shells: T.Group[] = []
	const round = makeShell()
	const webbing = new T.MeshStandardMaterial({
		side: T.DoubleSide,
		...scanned('fabric_leather_01'),
		color: new T.Color(0.23, 0.41, 0.53),
		normalScale: new T.Vector2(2, 2),
		roughness: 0.97,
	})
	box(gun, PARKERIZED, -0.046, 0, -0.021, 0.014, 0.083, 0.237, 0.005)
	for (let i = 0; i < 5; i++) {
		const shell = round.clone()
		const z = 0.055 - i * 0.039
		const y = 0.039 + 0.001 * Math.sin(i * 3)
		const x = -0.067
		shell.position.set(x, y, z)
		shell.rotation.y = 0.67 * i
		shells.push(shell)
		gun.add(shell)
		const loop = new T.Mesh(
			new T.CylinderGeometry(0.019, 0.019, 0.032, 32, 1, true),
			webbing,
		)
		loop.position.set(x, y - 0.054, z)
		gun.add(loop)
		for (let j = 0; j < 4; j++)
			ring(gun, RUBBER, x, y - 0.044 - j * 0.006, z, 0.019, 0.0006).rotation.x =
				Math.PI / 2
		for (const h of [-0.038, -0.07])
			ring(gun, PARKERIZED, x, y + h, z, 0.0185, 0.001).rotation.x = Math.PI / 2
	}
	for (const z of [-0.128, 0.09]) {
		cylinder(gun, PARKERIZED, -0.059, 0, z, 0.011, 0.021).rotation.z =
			Math.PI / 2
		cylinder(gun, ALLOY, -0.071, 0, z, 0.006, 0.003, 6).rotation.z = Math.PI / 2
		box(gun, RUBBER, -0.073, 0, z, 0.001, 0.002, 0.009).rotation.x = 0.67
	}
	return shells
}

function sights(gun: T.Group) {
	box(gun, PARKERIZED, 0, 0.056, -0.022, 0.056, 0.012, 0.29, 0.003)
	for (let i = 0; i < 14; i++) {
		const z = 0.115 - i * 0.0206
		for (const side of [-1, 1])
			box(gun, STEEL, side * 0.016, 0.065, z, 0.026, 0.009, 0.012, 0.0017)
	}
	box(gun, STEEL, 0, 0.071, 0.074, 0.065, 0.01, 0.071, 0.003)
	for (const s of [-1, 1]) {
		const x = s * 0.0265
		box(
			gun,
			PARKERIZED,
			x,
			0.089,
			0.073,
			0.009,
			0.038,
			0.055,
			0.004,
		).rotation.x = 0.14
		box(gun, ALLOY, x, 0.105, 0.073, 0.0094, 0.004, 0.046, 0.0016).rotation.x =
			0.14
		cylinder(gun, STEEL, s * 0.033, 0.085, 0.077, 0.012, 0.009).rotation.z =
			Math.PI / 2
		cylinder(gun, ALLOY, s * 0.038, 0.085, 0.077, 0.007, 0.002, 8).rotation.z =
			Math.PI / 2
		box(gun, RUBBER, s * 0.0393, 0.085, 0.077, 0.001, 0.002, 0.011).rotation.x =
			0.55
		box(gun, TRITIUM, x, 0.093, 0.101, 0.003, 0.004, 0.001, 0.0004)
	}
	box(gun, PARKERIZED, 0, 0.078, 0.081, 0.014, 0.009, 0.012, 0.002)
	ring(gun, PARKERIZED, 0, 0.092, 0.081, 0.013, 0.0034)
	ring(gun, STEEL, 0, 0.092, 0.084, 0.013, 0.0011)
	box(gun, STEEL, 0, 0.066, -0.722, 0.014, 0.047, 0.045, 0.003)
	for (const s of [-1, 1])
		box(
			gun,
			PARKERIZED,
			0.016 * s,
			0.075,
			-0.722,
			0.004,
			0.044,
			0.038,
			0.001,
		).rotation.z = -s * 0.18
	cylinder(gun, TRITIUM, 0, 0.092, -0.72, 0.004, 0.043).rotation.x = Math.PI / 2
}

function receiver(gun: T.Group) {
	// Leave the underside open between the rails for the hinged carrier.
	box(gun, STEEL, 0, 0.028, 0, 0.088, 0.049, 0.33, 0.009)
	for (const side of [-1, 1]) {
		box(gun, STEEL, side * 0.033, -0.024, 0, 0.022, 0.065, 0.33, 0.006)
		box(gun, ALLOY, side * 0.024, -0.053, -0.047, 0.004, 0.006, 0.18, 0.002)
		cylinder(gun, PARKERIZED, side * 0.032, -0.056, 0.083, 0.006, 0.003, 8)
	}
	box(gun, STEEL, 0, -0.025, 0.106, 0.058, 0.062, 0.118, 0.005)
	box(gun, STEEL, 0, -0.025, -0.152, 0.058, 0.062, 0.026, 0.004)
	box(gun, RUBBER, 0, 0.002, -0.047, 0.046, 0.005, 0.196)
	ring(gun, ALLOY, 0, -0.032, -0.138, 0.019, 0.0016)
	cylinder(gun, RUBBER, 0, -0.032, -0.138, 0.018, 0.003).rotation.x =
		Math.PI / 2

	const carrier = new T.Group()
	carrier.position.set(0, -0.047, 0.044)
	box(carrier, ALLOY, 0, 0, -0.082, 0.037, 0.005, 0.164, 0.002)
	box(carrier, PARKERIZED, 0, -0.002, -0.085, 0.013, 0.002, 0.119, 0.001)
	combine(carrier)
	gun.add(carrier)
	return carrier
}

function makePump() {
	const pump = new T.Group()
	const wood = new T.MeshPhysicalMaterial({
		...scanned('weathered_planks'),
		color: new T.Color(2.4, 1.08, 0.42),
		normalScale: new T.Vector2(0.38, 0.38),
		roughness: 0.78,
		clearcoat: 0.24,
		vertexColors: true,
		clearcoatRoughness: 0.36,
	})
	// Turn the grip and its grooves out of one piece. The same grain crosses
	// each groove, with the texture seam hidden against the barrel.
	const profile = [
		new T.Vector2(0, -0.146),
		new T.Vector2(0.034, -0.146),
		new T.Vector2(0.041, -0.142),
		new T.Vector2(0.044, -0.134),
	]
	for (let i = 0; i < 18; i++) {
		const z = (i - 8.5) * 0.014
		profile.push(
			new T.Vector2(0.044, z - 0.005),
			new T.Vector2(0.043, z - 0.003),
			new T.Vector2(0.04, z - 0.001),
			new T.Vector2(0.04, z + 0.001),
			new T.Vector2(0.043, z + 0.003),
			new T.Vector2(0.044, z + 0.005),
		)
	}
	profile.push(
		new T.Vector2(0.044, 0.134),
		new T.Vector2(0.041, 0.142),
		new T.Vector2(0.034, 0.146),
		new T.Vector2(0, 0.146),
	)
	const geometry = new T.LatheGeometry(profile, 48)
	const { position, uv } = geometry.attributes
	const colors = []
	for (let i = 0; i < position.count; i++) {
		const z = position.getY(i)
		uv.setXY(i, 0.75 + 0.08 * uv.getX(i), 0.525 + z * 1.12)
		// Darken recesses where the polished ridges shelter the grain.
		const radius = Math.hypot(position.getX(i), position.getZ(i))
		const shade =
			Math.abs(z) > 0.13
				? 0.83
				: T.MathUtils.mapLinear(radius, 0.04, 0.044, 0.38, 1)
		colors.push(shade, shade, shade)
	}
	geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
	const grip = new T.Mesh(geometry, wood)
	grip.rotation.set(Math.PI / 2, Math.PI, 0)
	grip.position.set(0, -0.032, -0.442)
	grip.receiveShadow = true
	pump.add(grip)
	return pump
}

export function makeShotgun() {
	const gun = new T.Group()
	const carrier = receiver(gun)
	box(gun, RUBBER, 0, -0.02, 0.246, 0.078, 0.115, 0.214, 0.024)
	box(gun, PARKERIZED, 0, 0.015, 0.15, 0.084, 0.07, 0.059, 0.013)
	box(gun, STEEL, 0, 0.049, 0.153, 0.028, 0.012, 0.044, 0.004)
	for (const side of [-1, 1]) {
		for (const z of [0.138, 0.172]) {
			cylinder(gun, PARKERIZED, 0.024 * side, 0.05, z, 0.007, 0.002, 24)
			cylinder(gun, ALLOY, 0.024 * side, 0.051, z, 0.004, 0.0015, 6)
			cylinder(gun, RUBBER, 0.024 * side, 0.052, z, 0.002, 0.001, 6)
		}
	}
	for (let i = 0; i < 35; i++)
		box(gun, RUBBER, 0, 0.038, 0.193 + i * 0.004, 0.057, 0.002, 0.0016, 0.0007)
	for (let i = 0; i < 7; i++)
		box(gun, ALLOY, 0, 0.055, 0.14 + i * 0.004, 0.023, 0.002, 0.0015, 0.0006)
	box(gun, CRIMP, 0, 0.048, 0.125, 0.02, 0.004, 0.01)
	for (const y of [0.023, -0.026]) {
		const barrel = cylinder(gun, BARREL, 0, y, -0.46, 0.022, 0.638, 64)
		barrel.rotation.x = Math.PI / 2
		// Align the brushed grain with the barrel axis.
		const uv = barrel.geometry.attributes.uv
		for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 2.7, uv.getX(i))
		for (const z of [-0.18, -0.685, -0.746]) {
			cylinder(gun, PARKERIZED, 0, y, z, 0.025, 0.032).rotation.x = Math.PI / 2
			ring(gun, ALLOY, 0, y, z + 0.016, 0.024, 0.001)
		}
	}
	box(gun, STEEL, 0, 0.047, -0.438, 0.016, 0.008, 0.564, 0.002)
	for (let i = 0; i < 13; i++)
		box(gun, PARKERIZED, 0, 0.051, -0.2 - i * 0.04, 0.017, 0.003, 0.018, 0.001)
	const shells = sideSaddle(gun)
	sights(gun)
	const pump = makePump()
	combine(gun)
	gun.add(pump)
	const hull = new T.Group()
	cylinder(hull, RED, 0, 0, 0, 0.015, 0.076)
	cylinder(hull, BRASS, 0, -0.035, 0, 0.016, 0.018)
	cylinder(hull, RUBBER, 0, 0.038, 0, 0.013, 0.001)
	combine(hull)
	return { gun, pump, shells, hull, carrier }
}
