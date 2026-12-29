import { spawnSync } from 'node:child_process'

// Bake the tileable surface shared by the rifle finishes. One tile covers 20 cm.
// detail.jpg packs mottling in red, scratches in green and oily smudges in blue.
// The normal map holds blasted grain, tool marks and the depth of each scratch.
const SIZE = 1024
let seed = 47
function random() {
	seed = (seed * 1664525 + 1013904223) >>> 0
	return seed / 2 ** 32
}

/** Smooth noise that repeats at the edges of the tile. */
function noise(columns: number, rows: number) {
	const grid = Float32Array.from({ length: columns * rows }, random)
	const ease = (t: number) => t * t * (3 - 2 * t)
	return (x: number, y: number) => {
		const u = (x / SIZE) * columns
		const v = (y / SIZE) * rows
		const left = Math.floor(u)
		const top = Math.floor(v)
		const at = (i: number, j: number) =>
			grid[((top + j) % rows) * columns + ((left + i) % columns)]
		const s = ease(u - left)
		const t = ease(v - top)
		return (
			(at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) +
			(at(0, 1) * (1 - s) + at(1, 1) * s) * t
		)
	}
}

function layers(...sizes: number[]) {
	const parts = sizes.map((size) => noise(size, size))
	const total = sizes.reduce((sum, _, i) => sum + 0.6 ** i, 0)
	return (x: number, y: number) =>
		parts.reduce((sum, part, i) => sum + part(x, y) * 0.6 ** i, 0) / total
}

const scratches = new Float32Array(SIZE * SIZE)
function scratch(
	x: number,
	y: number,
	angle: number,
	length: number,
	depth: number,
) {
	const bend = (random() - 0.5) * 0.004
	for (let i = 0; i < length * 2; i++) {
		const along = i / (length * 2)
		// Skip a little, as a hard edge does when it drags over the finish.
		const force = depth * Math.sin(Math.PI * along) * (0.55 + 0.45 * random())
		const left = Math.floor(x)
		const top = Math.floor(y)
		for (const [i, j] of [
			[0, 0],
			[1, 0],
			[0, 1],
			[1, 1],
		]) {
			const cover = (1 - Math.abs(x - left - i)) * (1 - Math.abs(y - top - j))
			const index =
				((top + j + SIZE) % SIZE) * SIZE + ((left + i + SIZE) % SIZE)
			scratches[index] = Math.max(scratches[index], force * cover)
		}
		x += Math.cos(angle) * 0.5
		y += Math.sin(angle) * 0.5
		angle += bend
	}
}
// Handling leaves tight groups of marks that run mostly along the gun.
for (let group = 0; group < 34; group++) {
	const x = random() * SIZE
	const y = random() * SIZE
	const angle = (random() - 0.5) * 1.5
	const count = 3 + Math.floor(random() * 9)
	for (let i = 0; i < count; i++)
		scratch(
			x + (random() - 0.5) * 95,
			y + (random() - 0.5) * 70,
			angle + (random() - 0.5) * 0.35,
			12 + random() ** 3 * 170,
			0.25 + random() * 0.6,
		)
}
for (let i = 0; i < 240; i++)
	scratch(
		random() * SIZE,
		random() * SIZE,
		random() * Math.PI,
		3 + random() * 9,
		0.2 + random() * 0.5,
	)

const mottling = layers(5, 13, 37, 101)
const smudges = layers(4, 9, 23)
const grain = layers(512, 256)
const machining = noise(7, 512)
const detail = Buffer.alloc(SIZE * SIZE * 3)
const heights = new Float32Array(SIZE * SIZE)
for (let y = 0; y < SIZE; y++) {
	for (let x = 0; x < SIZE; x++) {
		const i = y * SIZE + x
		const contrast = (value: number) =>
			Math.max(0, Math.min(255, 255 * (0.5 + (value - 0.5) * 2.1)))
		detail[i * 3] = contrast(mottling(x, y) + 0.12 * (grain(x, y) - 0.5))
		detail[i * 3 + 1] = Math.min(255, 255 * scratches[i])
		detail[i * 3 + 2] = contrast(smudges(x, y))
		heights[i] =
			grain(x, y) * 0.75 + machining(x, y) * 0.28 - scratches[i] * 0.85
	}
}
const normals = Buffer.alloc(SIZE * SIZE * 3)
for (let y = 0; y < SIZE; y++) {
	for (let x = 0; x < SIZE; x++) {
		const at = (i: number, j: number) =>
			heights[((y + j + SIZE) % SIZE) * SIZE + ((x + i + SIZE) % SIZE)]
		const dx = at(-1, 0) - at(1, 0)
		const dy = at(0, 1) - at(0, -1)
		const scale = 127.5 / Math.hypot(dx, dy, 1)
		const i = (y * SIZE + x) * 3
		normals[i] = 127.5 + dx * scale
		normals[i + 1] = 127.5 + dy * scale
		normals[i + 2] = 127.5 + scale
	}
}

for (const [name, pixels] of [
	['gunmetal_detail', detail],
	['gunmetal_nor_gl', normals],
] as const) {
	const options =
		`-v error -y -f rawvideo -pix_fmt rgb24 -s ${SIZE}x${SIZE} -i - ` +
		`-pix_fmt yuvj444p -q:v 3 public/materials/${name}.jpg`
	const { status, stderr } = spawnSync('ffmpeg', options.split(' '), {
		input: pixels,
	})
	if (status) throw new Error(String(stderr))
}
console.log('Baked the rifle finish')
