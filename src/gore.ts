import * as T from 'three'

const WIDTH = 1024
const HEIGHT = 576
export const SPLATTERS = 3

/**
 * Model blood as a height field instead of a painted picture. The film shader
 * derives colour, refraction and highlights from its thickness.
 * Red stores thickness. Green stores the delay before a drip reaches that point.
 */
function splatter(seed: number) {
	T.MathUtils.seededRandom(seed)
	const random = () => T.MathUtils.seededRandom()
	const range = (low: number, high: number) => low + random() * (high - low)
	// Overlapping drops add up, then share one surface, so neighbours run together.
	const pool = new Float32Array(WIDTH * HEIGHT)
	const runs = new Float32Array(WIDTH * HEIGHT)
	const delay = new Float32Array(WIDTH * HEIGHT)

	function drop(
		x: number,
		y: number,
		radius: number,
		depth: number,
		stretch = 1,
		angle = 0,
		wait = -1,
	) {
		const reach = Math.ceil(radius * stretch)
		const cos = Math.cos(angle)
		const sin = Math.sin(angle)
		const left = Math.round(x)
		const low = Math.round(y)
		for (let j = -reach; j <= reach; j++) {
			for (let i = -reach; i <= reach; i++) {
				const px = left + i
				const py = low + j
				if (px < 0 || py < 0 || px >= WIDTH || py >= HEIGHT) continue
				const dx = px - x
				const dy = py - y
				const u = (dx * cos + dy * sin) / (radius * stretch)
				const v = (dy * cos - dx * sin) / radius
				const d = u * u + v * v
				if (d >= 1) continue
				const height = depth * (1 - d) ** 2
				const index = py * WIDTH + px
				if (wait < 0) {
					pool[index] += height
				} else if (height > runs[index]) {
					if (!runs[index]) delay[index] = wait
					runs[index] = height
				}
			}
		}
	}

	const originX = WIDTH * 0.97
	const originY = HEIGHT * range(0.45, 0.7)
	function spray(count: number, near: number, far: number, size: number) {
		for (let i = 0; i < count; i++) {
			const angle = Math.PI + range(-1.5, 1.5)
			const reach = near + (far - near) * random() ** 1.7
			const x = originX + Math.cos(angle) * reach * WIDTH
			const y = originY + Math.sin(angle) * reach * WIDTH * 0.75
			// Leave the sight picture readable.
			const middle = Math.hypot(x - WIDTH / 2, (y - HEIGHT / 2) * 1.2)
			if (middle < 90 + random() * 130) continue
			// Most droplets are tiny. Only a few carry enough blood to look black.
			const radius = 1.1 + size * random() ** 5
			drop(x, y, radius, range(0.45, 1), 1 + random() ** 3 * 2.2, angle)
		}
	}
	spray(1500, 0.03, 0.8, 9)
	spray(420, 0.02, 0.34, 21)

	const heavy: { x: number; y: number; r: number }[] = []
	for (let i = 0; i < 13; i++) {
		const angle = Math.PI + range(-1.6, 1.6)
		const reach = range(0, 0.2) * WIDTH
		const x = originX + Math.cos(angle) * reach
		const y = originY + Math.sin(angle) * reach * 1.25
		const r = range(15, 37)
		heavy.push({ x, y, r })
		// A ragged cluster with thrown fingers instead of one round blob.
		for (let j = 0; j < 26; j++) {
			const turn = range(0, Math.PI * 2)
			const spread = r * random() ** 0.7 * 1.25
			drop(
				x + Math.cos(turn) * spread,
				y + Math.sin(turn) * spread,
				r * range(0.16, 0.62),
				range(0.25, 0.7),
				range(1, 2.1),
				turn,
			)
		}
	}
	// Spots around the remaining border frame the view.
	for (let i = 0; i < 260; i++) {
		const angle = range(0, Math.PI * 2)
		const reach = range(0.82, 1.3)
		drop(
			WIDTH * (0.5 + 0.5 * reach * Math.cos(angle)),
			HEIGHT * (0.5 + 0.5 * reach * Math.sin(angle)),
			1.2 + 15 * random() ** 5,
			range(0.4, 0.9),
			range(1, 1.5),
			angle,
		)
	}
	for (const { x, y, r } of heavy) {
		const length = range(50, 300)
		const width = range(2.6, 6)
		const phase = range(0, 6)
		let px = x + range(-0.4, 0.4) * r
		for (let s = 0; s < length; s++) {
			px += Math.sin(s * 0.031 + phase) * 0.13 + Math.sin(s * 0.11) * 0.06
			const taper = 1 - 0.45 * (s / length)
			drop(
				px,
				y - s,
				width * taper,
				0.62,
				1,
				0,
				0.2 + 2.4 * (s / length) ** 1.4,
			)
		}
		drop(px, y - length, width * 1.25, 1.1, 1.5, Math.PI / 2, 2.6)
	}
	const thickness = pool.map((amount, i) => {
		const level = Math.max(amount, runs[i])
		if (amount > 0.1) delay[i] = 0
		return level > 0.1 ? Math.min(1.5, Math.sqrt(level - 0.1)) : 0
	})

	const data = new Uint16Array(WIDTH * HEIGHT * 2)
	for (let i = 0; i < thickness.length; i++) {
		data[i * 2] = T.DataUtils.toHalfFloat(thickness[i])
		data[i * 2 + 1] = T.DataUtils.toHalfFloat(delay[i])
	}
	const map = new T.DataTexture(
		data,
		WIDTH,
		HEIGHT,
		T.RGFormat,
		T.HalfFloatType,
	)
	map.minFilter = map.magFilter = T.LinearFilter
	map.needsUpdate = true
	return map
}

export function makeGore() {
	const maps = Array.from({ length: SPLATTERS }, (_, i) =>
		splatter(311 + i * 97),
	)
	const uniforms = {
		blood: { value: maps[0] },
		// time since impact, remaining coverage, impact flash, low-health pulse
		wound: { value: new T.Vector4(99, 0, 0, 0) },
		mirror: { value: 0 },
	}
	let hits = 0
	const state = uniforms.wound.value
	return {
		uniforms,
		/** Side is negative when the impact came from the left. */
		hit(side: number) {
			// Later rounds of a burst deepen the same splatter instead of swapping it.
			if (state.x > 0.5) {
				uniforms.blood.value = maps[hits++ % maps.length]
				uniforms.mirror.value = side < 0 ? 1 : 0
			}
			state.set(0, 1, 1, state.w)
		},
		clear() {
			hits = 0
			state.set(99, 0, 0, 0)
		},
		update(dt: number, health: number, time: number) {
			state.x += dt
			if (health > 0 && state.x > 1.6)
				state.y = Math.max(0, state.y - dt * 0.23)
			state.z *= Math.exp(-dt * 4.2)
			const danger = T.MathUtils.clamp((50 - health) / 40, 0, 1)
			// Two close beats, then a rest.
			const beat = (time * 1.25) % 1
			const pulse =
				Math.exp(-((beat - 0.1) ** 2) * 190) +
				0.7 * Math.exp(-((beat - 0.32) ** 2) * 190)
			state.w = danger * (0.55 + 0.45 * pulse)
		},
	}
}
