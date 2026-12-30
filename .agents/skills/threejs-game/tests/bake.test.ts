// Known answers for the light baker. Run: node --test tests/bake.test.ts
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bake } from '../scripts/bake.ts'

const folder = mkdtempSync(join(tmpdir(), 'bake-'))
function scene(name: string, code: string) {
	const path = join(folder, name + '.mjs')
	writeFileSync(path, code)
	return path
}
/** Mean of one channel over a lightmap. */
const mean = (map: Float32Array, channel: number) => {
	let sum = 0
	for (let i = channel; i < map.length; i += 7) sum += map[i]
	return sum / (map.length / 7)
}
const near = (value: number, wanted: number, share: number) =>
	assert.ok(Math.abs(value / wanted - 1) < share, `${value.toFixed(4)} should be close to ${wanted.toFixed(4)}`)

/** A quad seen from the side that u × v points to. */
const QUAD = `const quad = (o, u, v) => {
	const p = (s, t) => o.map((value, i) => value + u[i] * s + v[i] * t)
	return [p(0,0), p(1,0), p(1,1), p(0,0), p(1,1), p(0,1)].flat()
}
`
const FLOOR = `{ name: 'floor', origin: [0,0,1], u: [1,0,0], v: [0,0,-1], width: 8, height: 8 }`
/** A unit box seen from the inside. */
const BOX = `const box = [
	...quad([0,0,1],[1,0,0],[0,0,-1]), ...quad([0,1,0],[1,0,0],[0,0,1]),
	...quad([0,0,0],[1,0,0],[0,1,0]), ...quad([1,0,1],[-1,0,0],[0,1,0]),
	...quad([0,0,1],[0,0,-1],[0,1,0]), ...quad([1,0,0],[0,0,1],[0,1,0]),
]
`

test('open ground under an even sky receives π times its radiance', async () => {
	const path = scene('open', QUAD + `export default { surfaces: [{ positions: quad([0,0,1],[1,0,0],[0,0,-1]), albedo: [.5,.5,.5] }], charts: [${FLOOR}], sky: () => [1, 2, 0] }`)
	const { maps } = await bake(path, { samples: 64 })
	near(mean(maps[0], 0), Math.PI, 0.001)
	near(mean(maps[0], 1), 2 * Math.PI, 0.001)
	assert.equal(mean(maps[0], 3), 0)
})

test('a sealed glowing box settles at emission / (1 − albedo)', async () => {
	const path = scene('furnace', QUAD + BOX + `export default { surfaces: [{ positions: box, albedo: [.5,.5,.5], emissive: [1,1,1] }], charts: [${FLOOR}], probes: { min: [.5,.5,.5], max: [.5,.5,.5], count: [1,1,1] } }`)
	const { maps, probeData } = await bake(path, { samples: 256, bounces: 14 })
	near(mean(maps[0], 0) + mean(maps[0], 3), 2 * Math.PI, 0.01)
	near(mean(maps[0], 0), Math.PI, 0.001)
	near(probeData[0], 2 * Math.PI, 0.01)
})

test('sun reflected by a large floor lights a ceiling by albedo × sun × cosine', async () => {
	const path = scene('sun', QUAD + `export default {
		surfaces: [{ positions: quad([-500,0,500],[1000,0,0],[0,0,-1000]), albedo: [.4,.4,.4] }],
		charts: [{ name: 'ceiling', origin: [0,1,0], u: [.1,0,0], v: [0,0,.1], width: 8, height: 8 }],
		sun: { direction: [0, 1, 1], color: [3, 3, 3] },
	}`)
	const { maps } = await bake(path, { samples: 256, bounces: 2 })
	near(mean(maps[0], 3), 0.4 * 3 * Math.SQRT1_2, 0.01)
	assert.equal(mean(maps[0], 0), 0, 'nothing comes straight from the sky')
})

test('texels under a crate take light from their neighbours instead of going black', async () => {
	const path = scene('crate', QUAD + `
		const top = quad([.25,.5,.75],[.5,0,0],[0,0,-.5])
		const sides = [...quad([.25,0,.75],[.5,0,0],[0,.5,0]), ...quad([.75,0,.25],[-.5,0,0],[0,.5,0]), ...quad([.25,0,.25],[0,0,.5],[0,.5,0]), ...quad([.75,0,.75],[0,0,-.5],[0,.5,0])]
		export default { surfaces: [{ positions: [...top, ...sides], albedo: [.5,.5,.5] }], charts: [{ ...${FLOOR}, width: 16, height: 16 }], sky: () => [1,1,1] }`)
	const { maps } = await bake(path, { samples: 64 })
	const darkest = Math.min(...Array.from({ length: 256 }, (_, i) => maps[0][i * 7]))
	assert.ok(darkest > 0.3, 'darkest texel ' + darkest)
})

test('two bakes of one scene are identical, whatever the number of threads', async () => {
	const path = scene('same', QUAD + BOX + `export default { surfaces: [{ positions: box, albedo: [.5,.5,.5], emissive: [1,1,1] }], charts: [${FLOOR}], probes: { min: [.2,.2,.2], max: [.8,.8,.8], count: [3,3,3] } }`)
	const [one, four] = await Promise.all([bake(path, { samples: 16, threads: 1 }), bake(path, { samples: 16, threads: 4 })])
	assert.deepEqual(one.maps, four.maps)
	assert.deepEqual(one.probeData, four.probeData)
})
