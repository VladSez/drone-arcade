#!/usr/bin/env node
/**
 * Path traces light that never changes into lightmaps and a grid of probes.
 *
 *   node bake.ts <scene.ts> --out public/light [--samples 256] [--bounces 4] [--threads n]
 *
 * Runs on the CPU in Node 24+ with no dependencies, using every core but one.
 * The scene module's default export is a BakeScene, or a function returning one.
 * Start with --samples 16 to check placement: noise falls with the square root of
 * the samples, so four times as many take four times as long and halve it.
 *
 * Writes <out>.json and <out>.bin, which assets/baked-light.ts loads.
 * Sky light and bounced light are kept apart, so a game can switch the bounce
 * off to show or debug it. Sunlight falling straight on a surface is left out:
 * the live shadow map draws that.
 */
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'

export type Vec = [number, number, number]
export type Surface = {
	/** Triangle corners, nine numbers each, wound anticlockwise seen from the front. */
	positions: ArrayLike<number>
	index?: ArrayLike<number>
	/** Linear colour, 0 to 1: the average of the texture, not its brightest part. */
	albedo: Vec
	/** Light given off, as radiance. */
	emissive?: Vec
}
/** A flat rectangle that gets its own lightmap: a corner and two edges. The lit side is u × v. */
export type Chart = { name: string; origin: Vec; u: Vec; v: Vec; width: number; height: number }
export type BakeScene = {
	surfaces: Surface[]
	charts?: Chart[]
	/** Probes light moving objects. They are placed evenly from min to max. */
	probes?: { min: Vec; max: Vec; count: Vec }
	/** Points towards the sun. Colour × intensity, as given to DirectionalLight. */
	sun?: { direction: Vec; color: Vec }
	/** Radiance arriving from a direction where nothing is hit. */
	sky?: (x: number, y: number, z: number) => Vec
}

type Job = { chart: number; row: number } | { probes: true; from: number; to: number }

const EPSILON = 1e-4
const LEAF = 4

/** Triangles in a bounding volume tree, laid out in flat arrays for speed. */
function buildTree(surfaces: Surface[]) {
	const corners: number[] = []
	const owner: number[] = []
	surfaces.forEach(({ positions, index }, surface) => {
		const count = index ? index.length : positions.length / 3
		for (let i = 0; i < count; i++) {
			const vertex = index ? index[i] : i
			corners.push(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2])
			if (i % 3 === 2) owner.push(surface)
		}
	})
	const total = owner.length
	if (!total) throw new Error('The scene has no triangles')
	if (corners.some(Number.isNaN)) throw new Error('A surface has missing or invalid positions')
	const order = Array.from({ length: total }, (_, i) => i)
	const centre = (t: number, axis: number) => corners[t * 9 + axis] + corners[t * 9 + 3 + axis] + corners[t * 9 + 6 + axis]
	const bounds: number[] = []
	/** For a branch: the second child. For a leaf: −1 − first triangle. */
	const link: number[] = []
	const size: number[] = []
	const build = (from: number, to: number) => {
		const node = link.length
		const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
		const middle = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
		for (let i = from; i < to; i++) {
			for (let axis = 0; axis < 3; axis++) {
				for (let c = 0; c < 9; c += 3) {
					const value = corners[order[i] * 9 + c + axis]
					box[axis] = Math.min(box[axis], value)
					box[axis + 3] = Math.max(box[axis + 3], value)
				}
				const value = centre(order[i], axis)
				middle[axis] = Math.min(middle[axis], value)
				middle[axis + 3] = Math.max(middle[axis + 3], value)
			}
		}
		bounds.push(...box)
		link.push(0)
		size.push(0)
		const spread = [0, 1, 2].map((axis) => middle[axis + 3] - middle[axis])
		const axis = spread.indexOf(Math.max(...spread))
		if (to - from <= LEAF || spread[axis] <= 0) {
			link[node] = -1 - from
			size[node] = to - from
			return
		}
		const part = order.slice(from, to).sort((a, b) => centre(a, axis) - centre(b, axis))
		for (let i = 0; i < part.length; i++) order[from + i] = part[i]
		const half = (from + to) >> 1
		build(from, half)
		link[node] = link.length
		build(half, to)
	}
	build(0, total)
	const triangles = new Float64Array(total * 9)
	const normals = new Float64Array(total * 3)
	const owners = new Int32Array(total)
	order.forEach((t, i) => {
		const a = corners.slice(t * 9, t * 9 + 9)
		const e1 = [a[3] - a[0], a[4] - a[1], a[5] - a[2]]
		const e2 = [a[6] - a[0], a[7] - a[1], a[8] - a[2]]
		triangles.set([a[0], a[1], a[2], ...e1, ...e2], i * 9)
		const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
		const length = Math.hypot(n[0], n[1], n[2]) || 1
		normals.set(n.map((value) => value / length), i * 3)
		owners[i] = surfaces.length ? owner[t] : 0
	})
	return { bounds: Float64Array.from(bounds), link: Int32Array.from(link), size: Int32Array.from(size), triangles, normals, owners }
}

function makeTracer(scene: BakeScene, bounces: number) {
	const { bounds, link, size, triangles, normals, owners } = buildTree(scene.surfaces)
	const stack = new Int32Array(64)
	let hitDistance = 0
	let seed = 1
	/** Mulberry32: quick, and repeatable so that two bakes can be compared. */
	const random = () => {
		seed = (seed + 0x6d2b79f5) | 0
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}

	/** Returns the triangle hit, or −1. With `any`, stops at the first one found. */
	function cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, any: boolean) {
		const ix = 1 / dx
		const iy = 1 / dy
		const iz = 1 / dz
		let nearest = Infinity
		let found = -1
		let top = 0
		stack[top++] = 0
		while (top) {
			const node = stack[--top]
			const b = node * 6
			let near = 0
			let far = nearest
			let t1 = (bounds[b] - ox) * ix
			let t2 = (bounds[b + 3] - ox) * ix
			// A ray lying in the plane of a box side gives NaN; treat that as inside.
			if (t1 > t2) [t1, t2] = [t2, t1]
			if (t1 > near) near = t1
			if (t2 < far) far = t2
			t1 = (bounds[b + 1] - oy) * iy
			t2 = (bounds[b + 4] - oy) * iy
			if (t1 > t2) [t1, t2] = [t2, t1]
			if (t1 > near) near = t1
			if (t2 < far) far = t2
			t1 = (bounds[b + 2] - oz) * iz
			t2 = (bounds[b + 5] - oz) * iz
			if (t1 > t2) [t1, t2] = [t2, t1]
			if (t1 > near) near = t1
			if (t2 < far) far = t2
			// Leave room for rounding, or flat boxes let rays slip through.
			if (near > far * 1.0000001 + 1e-9) continue
			if (link[node] >= 0) {
				stack[top++] = link[node]
				stack[top++] = node + 1
				continue
			}
			const first = -1 - link[node]
			for (let t = first; t < first + size[node]; t++) {
				const o = t * 9
				const e1x = triangles[o + 3]
				const e1y = triangles[o + 4]
				const e1z = triangles[o + 5]
				const e2x = triangles[o + 6]
				const e2y = triangles[o + 7]
				const e2z = triangles[o + 8]
				const px = dy * e2z - dz * e2y
				const py = dz * e2x - dx * e2z
				const pz = dx * e2y - dy * e2x
				const det = e1x * px + e1y * py + e1z * pz
				if (det > -1e-12 && det < 1e-12) continue
				const inverse = 1 / det
				const sx = ox - triangles[o]
				const sy = oy - triangles[o + 1]
				const sz = oz - triangles[o + 2]
				const u = (sx * px + sy * py + sz * pz) * inverse
				if (u < -1e-9 || u > 1 + 1e-9) continue
				const qx = sy * e1z - sz * e1y
				const qy = sz * e1x - sx * e1z
				const qz = sx * e1y - sy * e1x
				const v = (dx * qx + dy * qy + dz * qz) * inverse
				if (v < -1e-9 || u + v > 1 + 1e-9) continue
				const distance = (e2x * qx + e2y * qy + e2z * qz) * inverse
				if (distance <= EPSILON || distance >= nearest) continue
				nearest = distance
				found = t
				if (any) return found
			}
		}
		hitDistance = nearest
		return found
	}

	const sun = scene.sun
	const s = sun ? Math.hypot(...sun.direction) : 1
	const sunX = sun ? sun.direction[0] / s : 0
	const sunY = sun ? sun.direction[1] / s : 0
	const sunZ = sun ? sun.direction[2] / s : 0
	/** Sky light, bounced light, and whether the ray met the back of a surface. */
	const result = { sky: [0, 0, 0], bounce: [0, 0, 0], inside: false }

	/** Radiance arriving along one ray. */
	function radiance(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number) {
		const { sky, bounce } = result
		sky[0] = sky[1] = sky[2] = bounce[0] = bounce[1] = bounce[2] = 0
		result.inside = false
		let r = 1
		let g = 1
		let b = 1
		for (let depth = 0; depth <= bounces; depth++) {
			const hit = cast(ox, oy, oz, dx, dy, dz, false)
			const into = depth ? bounce : sky
			if (hit < 0) {
				if (scene.sky) {
					const light = scene.sky(dx, dy, dz)
					into[0] += r * light[0]
					into[1] += g * light[1]
					into[2] += b * light[2]
				}
				return
			}
			let nx = normals[hit * 3]
			let ny = normals[hit * 3 + 1]
			let nz = normals[hit * 3 + 2]
			if (nx * dx + ny * dy + nz * dz > 0) {
				if (!depth) result.inside = true
				return
			}
			const { albedo, emissive } = scene.surfaces[owners[hit]]
			if (emissive) {
				into[0] += r * emissive[0]
				into[1] += g * emissive[1]
				into[2] += b * emissive[2]
			}
			if (depth === bounces) return
			r *= albedo[0]
			g *= albedo[1]
			b *= albedo[2]
			ox += dx * hitDistance + nx * EPSILON
			oy += dy * hitDistance + ny * EPSILON
			oz += dz * hitDistance + nz * EPSILON
			const facing = nx * sunX + ny * sunY + nz * sunZ
			if (sun && facing > 0 && cast(ox, oy, oz, sunX, sunY, sunZ, true) < 0) {
				// Irradiance times albedo / π; the albedo is already in r, g and b.
				const lit = facing / Math.PI
				bounce[0] += r * sun.color[0] * lit
				bounce[1] += g * sun.color[1] * lit
				bounce[2] += b * sun.color[2] * lit
			}
			;[dx, dy, dz] = scatter(nx, ny, nz, random(), random())
		}
	}

	/** A cosine-weighted direction around a normal. */
	function scatter(nx: number, ny: number, nz: number, a: number, b: number) {
		const radius = Math.sqrt(a)
		const angle = 2 * Math.PI * b
		const x = radius * Math.cos(angle)
		const y = radius * Math.sin(angle)
		const z = Math.sqrt(Math.max(0, 1 - a))
		// Duff et al., an orthonormal basis without a branch.
		const sign = nz >= 0 ? 1 : -1
		const p = -1 / (sign + nz)
		const q = nx * ny * p
		return [
			x * (1 + sign * nx * nx * p) + y * q + z * nx,
			x * sign * q + y * (sign + ny * ny * p) + z * ny,
			-x * sign * nx - y * ny + z * nz,
		]
	}
	return { radiance, result, random, scatter, reseed: (value: number) => (seed = value | 0) }
}

async function readScene(path: string): Promise<BakeScene> {
	const found = (await import(pathToFileURL(resolve(path)).href)).default
	const scene = typeof found === 'function' ? await found() : found
	if (!scene?.surfaces) throw new Error(path + ' must export a BakeScene by default')
	return scene
}

/** Light of one lightmap row: sky and bounce as RGB irradiance, then a validity flag each. */
function bakeRow(tracer: ReturnType<typeof makeTracer>, chart: Chart, row: number, samples: number) {
	const { origin, u, v, width, height } = chart
	const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
	const length = Math.hypot(normal[0], normal[1], normal[2])
	const [nx, ny, nz] = normal.map((value) => value / length)
	const out = new Float32Array(width * 7)
	const side = Math.max(1, Math.round(Math.sqrt(samples)))
	for (let column = 0; column < width; column++) {
		let inside = 0
		const o = column * 7
		for (let i = 0; i < side * side; i++) {
			// Spread directions over a grid, and positions over the texel.
			const s = (column + tracer.random()) / width
			const t = (row + tracer.random()) / height
			const [dx, dy, dz] = tracer.scatter(nx, ny, nz, ((i % side) + tracer.random()) / side, (Math.floor(i / side) + tracer.random()) / side)
			tracer.radiance(
				origin[0] + u[0] * s + v[0] * t + nx * EPSILON * 10,
				origin[1] + u[1] * s + v[1] * t + ny * EPSILON * 10,
				origin[2] + u[2] * s + v[2] * t + nz * EPSILON * 10,
				dx,
				dy,
				dz,
			)
			if (tracer.result.inside) {
				inside++
				continue
			}
			for (let c = 0; c < 3; c++) {
				out[o + c] += tracer.result.sky[c]
				out[o + 3 + c] += tracer.result.bounce[c]
			}
		}
		const seen = side * side - inside
		for (let c = 0; c < 6; c++) out[o + c] *= seen ? Math.PI / seen : 0
		// Mostly surrounded by back faces: the texel is buried in another object.
		out[o + 6] = inside < side * side * 0.25 ? 1 : 0
	}
	return out
}

/** Four spherical harmonic coefficients per colour, already convolved for diffuse light. */
function bakeProbes(tracer: ReturnType<typeof makeTracer>, { min, max, count }: NonNullable<BakeScene['probes']>, from: number, to: number, samples: number) {
	const out = new Float32Array((to - from) * 13)
	for (let index = from; index < to; index++) {
		tracer.reseed(index * 7919 + 17)
		const cell = [index % count[0], Math.floor(index / count[0]) % count[1], Math.floor(index / (count[0] * count[1]))]
		const at = cell.map((value, axis) => (count[axis] > 1 ? min[axis] + ((max[axis] - min[axis]) * value) / (count[axis] - 1) : (min[axis] + max[axis]) / 2))
		const o = (index - from) * 13
		let inside = 0
		for (let i = 0; i < samples; i++) {
			const y = 1 - (2 * (i + tracer.random())) / samples
			const ring = Math.sqrt(Math.max(0, 1 - y * y))
			const angle = i * 2.399963229728653 + tracer.random() * 0.1
			const x = ring * Math.cos(angle)
			const z = ring * Math.sin(angle)
			tracer.radiance(at[0], at[1], at[2], x, y, z)
			if (tracer.result.inside) {
				inside++
				continue
			}
			for (let c = 0; c < 3; c++) {
				const light = tracer.result.sky[c] + tracer.result.bounce[c]
				out[o + c] += light
				out[o + 3 + c] += light * x
				out[o + 6 + c] += light * y
				out[o + 9 + c] += light * z
			}
		}
		// E(n) = π × mean + 2π × mean(L · direction) · n
		for (let c = 0; c < 12; c++) out[o + c] *= ((c < 3 ? 1 : 2) * Math.PI) / Math.max(1, samples - inside)
		out[o + 12] = inside < samples * 0.25 ? 1 : 0
	}
	return out
}

/** Copies light into buried texels from their nearest neighbours, so filtering never blends in black. */
function fill(data: Float32Array, stride: number, size: number[]) {
	const [w, h, d] = size
	const flag = stride - 1
	let missing = 0
	for (let pass = 0; pass < Math.max(w, h, d); pass++) {
		missing = 0
		const known = Uint8Array.from({ length: w * h * d }, (_, i) => data[i * stride + flag])
		let changed = false
		for (let i = 0; i < w * h * d; i++) {
			if (known[i]) continue
			missing++
			const x = i % w
			const y = Math.floor(i / w) % h
			const z = Math.floor(i / (w * h))
			let count = 0
			const sum = new Float64Array(flag)
			for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
				if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h || z + dz < 0 || z + dz >= d) continue
				const other = i + dx + dy * w + dz * w * h
				if (!known[other]) continue
				count++
				for (let c = 0; c < flag; c++) sum[c] += data[other * stride + c]
			}
			if (!count) continue
			for (let c = 0; c < flag; c++) data[i * stride + c] = sum[c] / count
			data[i * stride + flag] = 1
			changed = true
		}
		if (!changed) break
	}
	return missing
}

const { Float16Array: Half } = globalThis as unknown as { Float16Array: { from(values: ArrayLike<number>): { buffer: ArrayBuffer } } }

/** Bakes a scene and returns the light in memory; the command line below writes it to disk. */
export async function bake(path: string, { samples = 256, bounces = 4, threads = Math.max(1, availableParallelism() - 1) } = {}) {
	const scene = await readScene(path)
	const charts = scene.charts ?? []
	for (const { name, u, v, width, height } of charts) {
		const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
		if (Math.abs(dot) > 0.001 * Math.hypot(...u) * Math.hypot(...v)) throw new Error(`Chart ${name}: u and v must be at right angles`)
		if (!(width > 0 && height > 0)) throw new Error(`Chart ${name}: width and height must be positive`)
	}
	const maps = charts.map(({ width, height }) => new Float32Array(width * height * 7))
	const probeCount = scene.probes ? scene.probes.count.reduce((product, value) => product * value, 1) : 0
	const probes = new Float32Array(probeCount * 13)
	const jobs: Job[] = charts.flatMap(({ height }, chart) => Array.from({ length: height }, (_, row) => ({ chart, row })))
	for (let from = 0; from < probeCount; from += 16) jobs.push({ probes: true, from, to: Math.min(probeCount, from + 16) })
	let next = 0
	let done = 0
	await Promise.all(
		Array.from({ length: Math.min(threads, jobs.length) }, () => {
			const worker = new Worker(new URL(import.meta.url), { workerData: { bake: true, path, samples, bounces } })
			return new Promise<void>((finish, fail) => {
				worker.on('error', fail)
				worker.on('message', (message: { job?: Job; data?: Float32Array }) => {
					if (message.job && message.data) {
						if ('probes' in message.job) probes.set(message.data, message.job.from * 13)
						else maps[message.job.chart].set(message.data, message.job.row * charts[message.job.chart].width * 7)
						done++
						if (process.stderr.isTTY) process.stderr.write(`\rBaking ${Math.round((100 * done) / jobs.length)}%`)
					}
					if (next < jobs.length) worker.postMessage(jobs[next++])
					else void worker.terminate().then(() => finish())
				})
			})
		}),
	)
	const buried = maps.map((map, i) => fill(map, 7, [charts[i].width, charts[i].height, 1]))
	const buriedProbes = scene.probes ? fill(probes, 13, scene.probes.count) : 0
	return { charts, maps, probes: scene.probes, probeData: probes, buried, buriedProbes }
}

if (!isMainThread && workerData?.bake) {
	const { path, samples, bounces } = workerData
	const scene = await readScene(path)
	const tracer = makeTracer(scene, bounces)
	parentPort?.on('message', (job: Job) => {
		if ('probes' in job && scene.probes) {
			parentPort?.postMessage({ job, data: bakeProbes(tracer, scene.probes, job.from, job.to, samples * 2) })
		} else if ('chart' in job && scene.charts) {
			tracer.reseed(job.chart * 104729 + job.row * 7919 + 1)
			parentPort?.postMessage({ job, data: bakeRow(tracer, scene.charts[job.chart], job.row, samples) })
		}
	})
	parentPort?.postMessage({})
} else if (isMainThread && process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			out: { type: 'string', default: 'public/light' },
			samples: { type: 'string', default: '256' },
			bounces: { type: 'string', default: '4' },
			threads: { type: 'string' },
		},
	})
	if (!positionals[0]) {
		console.error('Usage: node bake.ts <scene.ts> --out public/light [--samples 256] [--bounces 4]')
		process.exit(2)
	}
	const started = performance.now()
	const light = await bake(positionals[0], {
		samples: Number(values.samples),
		bounces: Number(values.bounces),
		...(values.threads ? { threads: Number(values.threads) } : {}),
	})
	const parts: Buffer[] = []
	let offset = 0
	/** Half floats hold HDR light at half the size, and every WebGL 2 device can filter them. */
	const store = (values: ArrayLike<number>) => {
		const bytes = Buffer.from(Half.from(values).buffer)
		const at = offset
		parts.push(bytes)
		offset += bytes.length
		return at
	}
	const rgba = (data: Float32Array, stride: number, first: number) =>
		Float32Array.from({ length: (data.length / stride) * 4 }, (_, i) => (i % 4 === 3 ? 1 : data[Math.floor(i / 4) * stride + first + (i % 4)]))
	const charts = light.charts.map(({ name, width, height, origin, u, v }, i) => ({
		name,
		origin,
		u,
		v,
		width,
		height,
		sky: store(rgba(light.maps[i], 7, 0)),
		bounce: store(rgba(light.maps[i], 7, 3)),
	}))
	const probes = light.probes && { ...light.probes, bands: [0, 3, 6, 9].map((first) => store(rgba(light.probeData, 13, first))) }
	mkdirSync(dirname(resolve(values.out)), { recursive: true })
	writeFileSync(values.out + '.bin', Buffer.concat(parts))
	writeFileSync(values.out + '.json', JSON.stringify({ version: 1, charts, probes }) + '\n')
	const texels = light.charts.reduce((sum, { width, height }) => sum + width * height, 0)
	console.log(
		`${texels} texels and ${light.probeData.length / 13} probes in ${((performance.now() - started) / 1000).toFixed(1)} s, ` +
			`${(offset / 1024).toFixed(0)} KB`,
	)
	light.buried.forEach((count, i) => count && console.log(`${light.charts[i].name}: ${count} texels have no lit neighbour. Is the chart facing the right way?`))
	if (light.buriedProbes) console.log(light.buriedProbes + ' probes are sealed inside objects.')
}
