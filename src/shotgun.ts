import * as T from 'three'
import { bluedMetal, scanned, texture } from './materials.ts'
import { box, cylinder, combine, ring } from './models.ts'

const STEEL = bluedMetal(0x484f55, 0.355)
const PARKERIZED = bluedMetal(0x35383b, 0.47)
const ALLOY = bluedMetal(0x848582, 0.315)
const RUBBER = new T.MeshStandardMaterial({
	...scanned('fabric_leather_01'),
	color: 0x393e40,
	normalScale: new T.Vector2(0.29, 0.29),
	roughness: 0.81,
})
const BRASS = new T.MeshStandardMaterial({
	map: texture('/materials/bluing.png'),
	color: new T.Color(3.65, 2.1, 0.65),
	roughness: 0.36,
	metalness: 0.89,
	envMapIntensity: 1.55,
	bumpMap: texture('/materials/bluing.png'),
	bumpScale: 0.00007,
})
const RED = new T.MeshStandardMaterial({ color: 0x9b2116, roughness: 0.42 })
const TRITIUM = new T.MeshBasicMaterial({ color: new T.Color(3, 0.55, 0.067) })

function shellStamp() {
	const canvas = document.createElement('canvas')
	canvas.width = canvas.height = 256
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Shell texture unavailable')
	ctx.translate(128, 128)
	ctx.fillStyle = '#261807'
	ctx.textAlign = 'center'
	ctx.font = 'bold 33px Arial'
	for (const ch of '12  •  DEPOT  •  12  •  ') {
		ctx.fillText(ch, 0, -72)
		ctx.rotate((Math.PI * 2) / 24)
	}
	const map = new T.CanvasTexture(canvas)
	map.colorSpace = T.SRGBColorSpace
	map.anisotropy = 8
	return new T.MeshBasicMaterial({ map, alphaTest: 0.38, side: T.DoubleSide })
}

/** Local origin at the primer so the thumb can track the brass rim. */
function makeShell() {
	const shell = new T.Group()
	cylinder(shell, RED, 0, -0.048, 0, 0.016, 0.081)
	ring(shell, RED, 0, -0.088, 0, 0.0146, 0.0014).rotation.x = Math.PI / 2
	for (let i = 0; i < 4; i++)
		box(shell, RUBBER, 0, -0.0885, 0, 0.026, 0.0003, 0.00065).rotation.y =
			(i * Math.PI) / 4
	cylinder(shell, BRASS, 0, -0.01, 0, 0.0163, 0.02)
	cylinder(shell, BRASS, 0, 0, 0, 0.0178, 0.0026, 48)
	ring(shell, BRASS, 0, 0.001, 0, 0.0164, 0.00076).rotation.x = Math.PI / 2
	ring(shell, RUBBER, 0, 0.001, 0, 0.0059, 0.00065).rotation.x = Math.PI / 2
	cylinder(shell, ALLOY, 0, 0.0013, 0, 0.0054, 0.0006)
	cylinder(shell, BRASS, 0, 0.0016, 0, 0.0037, 0.00045)
	const ink = new T.Mesh(new T.PlaneGeometry(0.032, 0.032), shellStamp())
	ink.rotation.x = -Math.PI / 2
	ink.position.set(0, 0.0014, 0)
	shell.add(ink)
	combine(shell)
	return shell
}

function sideSaddle(gun: T.Group) {
	const shells: T.Group[] = []
	const round = makeShell()
	const webbing = RUBBER.clone()
	webbing.side = T.DoubleSide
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
	box(gun, RED, 0, 0.048, 0.125, 0.02, 0.004, 0.01)
	for (const y of [0.023, -0.026]) {
		const barrel = cylinder(gun, STEEL, 0, y, -0.46, 0.022, 0.638, 64)
		barrel.rotation.x = Math.PI / 2
		// Align the brushed grain with the barrel axis.
		const uv = barrel.geometry.attributes.uv
		for (let i = 0; i < uv.count; i++)
			uv.setXY(i, uv.getY(i) * 2.7, uv.getX(i) * 0.56)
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
	const pump = new T.Group()
	const wood = new T.MeshStandardMaterial({
		...scanned('weathered_planks'),
		color: 0xca8251,
		roughness: 0.67,
	})
	box(pump, wood, 0, -0.032, -0.442, 0.087, 0.083, 0.291, 0.022)
	for (let i = 0; i < 18; i++)
		box(
			pump,
			PARKERIZED,
			0,
			-0.037,
			-0.563 + i * 0.014,
			0.089,
			0.075,
			0.005,
			0.002,
		)
	combine(gun)
	combine(pump)
	gun.add(pump)
	const hull = new T.Group()
	cylinder(hull, RED, 0, 0, 0, 0.015, 0.076)
	cylinder(hull, BRASS, 0, -0.035, 0, 0.016, 0.018)
	cylinder(hull, RUBBER, 0, 0.038, 0, 0.013, 0.001)
	combine(hull)
	return { gun, pump, shells, hull, carrier }
}
