import { writeFileSync } from 'node:fs'
import { Ray, Vector3 } from 'three'
import { distanceToCover, FIXED_OBSTACLES } from '../src/arena.ts'

// Integrate one diffuse bounce from sunlit floor patches onto the four walls.
// Distances are in metres. The room orientation matches the wall UVs in depot.ts.
const sun = new Vector3(0.85, 1, -0.55).normalize()
const patches = []
const step = 0.32
for (let x = -12 + step / 2; x < 12; x += step) {
	for (let z = -18 + step / 2; z < 18; z += step) {
		const ray = new Ray(new Vector3(x, 0.001, z), sun)
		const end = ray.at(distanceToCover(ray, FIXED_OBSTACLES), new Vector3())
		const throughRoof =
			end.y > 9.99 && Math.abs(end.x - Math.round(end.x / 8) * 8) < 2
		const throughWindow = end.x > 11.99 && end.y > 4 && end.y < 9
		if (throughRoof || throughWindow) patches.push({ x, z })
	}
}

const width = 144
const height = 40
const pixels = new Uint8Array(width * height * 4)
for (let wall = 0; wall < 4; wall++) {
	const sign = wall < 2 ? 1 : -1
	for (let row = 0; row < height; row++) {
		const y = ((row + 0.5) * 10) / height
		for (let column = 0; column < width; column++) {
			const u = (column + 0.5) / width - 0.5
			const x = wall % 2 ? 12 * sign : 24 * u * sign
			const z = wall % 2 ? 36 * u * sign : -18 * sign
			let irradiance = 0
			for (const patch of patches) {
				const dx = patch.x - x
				const dz = patch.z - z
				const r2 = dx * dx + dz * dz + y * y
				const normalDistance = Math.abs(wall % 2 ? dx : dz)
				irradiance += (y * normalDistance) / (r2 * r2)
			}
			const bounce = (irradiance * step ** 2) / Math.PI
			pixels[wall * width * height + row * width + column] = Math.min(
				255,
				Math.round(510 * bounce),
			)
		}
	}
}
writeFileSync('public/bounce.bin', pixels)
console.log(
	'Sunlit patches:',
	patches.length,
	' •  Wall samples:',
	pixels.length,
)

// Cosine-weighted hemisphere rays pick up both skylight and diffuse wall
// return. Only bake permanent cover. Each breakable section casts a live shadow.
const samples = 384
const directions = Array.from({ length: samples }, (_, i) => {
	const r = Math.sqrt((i + 0.5) / samples)
	return new Vector3(
		r * Math.cos(i * 2.399963),
		Math.sqrt(1 - r * r),
		r * Math.sin(i * 2.399963),
	)
})
const ground = new Uint8Array(144 * 216 * 4)
for (let row = 0; row < 216; row++) {
	for (let column = 0; column < 144; column++) {
		const origin = new Vector3(
			(column + 0.5) / 6 - 12,
			0.002,
			18 - (row + 0.5) / 6,
		)
		const end = new Vector3()
		let sky = 0
		let reflected = 0
		for (const direction of directions) {
			const ray = new Ray(origin, direction)
			ray.at(distanceToCover(ray, FIXED_OBSTACLES), end)
			if (end.y > 9.99) {
				if (Math.abs(end.x - Math.round(end.x / 8) * 8) < 2) sky++
				continue
			}
			const side = Math.abs(end.x) > 11.999
			if (!side && Math.abs(end.z) < 17.999) continue
			if (end.y > 4 && end.y < 9) {
				sky += end.x > 11.999 ? 1.8 : 0.64
				continue
			}
			const wall = side ? (end.x > 0 ? 1 : 3) : end.z > 0 ? 2 : 0
			const u = (wall < 2 ? 1 : -1) * (side ? end.z / 36 : end.x / 24) + 0.5
			const offset =
				Math.min(width - 1, Math.floor(u * width)) +
				Math.floor(end.y * 4) * width
			reflected += pixels[wall * width * height + offset] / 255
		}
		const fill = sky / samples
		const warm = reflected / samples
		const i = (row * 144 + column) * 4
		ground[i] = Math.min(255, 255 * (fill * 0.62 + warm))
		ground[i + 1] = Math.min(255, 255 * (fill * 0.82 + warm * 0.74))
		ground[i + 2] = Math.min(255, 255 * (fill + warm * 0.47))
		ground[i + 3] = 255
	}
}
writeFileSync('public/ground.bin', ground)
console.log('Floor visibility rays:', (samples * ground.length) / 4)
