#!/usr/bin/env node
// Renders spatial-audio.ts offline in Chromium and measures what each ear gets.
//
//   node test-audio.mjs [path/to/spatial-audio.ts]
//
// Run it after adapting the kit. Needs Playwright in the current folder and Node 22.13+.
import { readFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const path = resolve(process.argv[2] ?? join(here, '../assets/spatial-audio.ts'))
const code = stripTypeScriptTypes(readFileSync(path, 'utf8'))
const { chromium } = createRequire(join(process.cwd(), 'noop.js'))('playwright')
const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto('about:blank')
const results = await page.evaluate(async (code) => {
	const kit = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
	const RATE = 48000
	const ROOM = { size: [24, 10, 36], absorption: 0.08, open: 0.05 }

	/** Plays a burst of noise and returns what reaches each ear. */
	async function hear(options, { room, seconds = 1, setup, duration = 0.3 } = {}) {
		const audio = new OfflineAudioContext(2, RATE * seconds, RATE)
		const sound = kit.makeAudio(audio)
		const buffer = audio.createBuffer(1, RATE * duration, RATE)
		const data = buffer.getChannelData(0)
		let seed = 7
		for (let i = 0; i < data.length; i++) {
			seed = (seed * 48271) % 2147483647
			data[i] = (seed / 1073741823.5 - 1) * 0.25
		}
		sound.add('noise', buffer)
		sound.listen({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 0, z: -1 })
		if (room) sound.setRoom(room)
		setup?.(sound)
		// Skip listener smoothing: start once it has settled.
		if (options) sound.play('noise', { vary: 0, delay: 0.3, wet: room ? 1 : 0, ...options })
		const out = await audio.startRendering()
		return [out.getChannelData(0), out.getChannelData(1)]
	}
	const db = (value) => 20 * Math.log10(Math.max(1e-9, value))
	const rms = (samples, from = 0.3, to = 0.65) => {
		let sum = 0
		const a = Math.floor(from * RATE)
		const b = Math.min(samples.length, Math.floor(to * RATE))
		for (let i = a; i < b; i++) sum += samples[i] ** 2
		return db(Math.sqrt(sum / Math.max(1, b - a)))
	}
	/** Energy above about 4 kHz, from the difference of neighbouring samples. */
	const treble = (samples) => rms(samples.map((value, i) => (i > 1 ? value - 2 * samples[i - 1] + samples[i - 2] : 0)))
	const results = []
	const check = (name, pass, detail) => results.push({ name, pass, detail })
	const at = (x, y, z) => ({ at: { x, y, z } })

	const right = await hear(at(4, 1.7, 0))
	const left = await hear(at(-4, 1.7, 0))
	const lead = rms(right[1]) - rms(right[0])
	check('right is louder in the right ear', lead > 4, lead.toFixed(1) + ' dB')
	check('left mirrors right', Math.abs(rms(left[0]) - rms(left[1]) - lead) < 2, (rms(left[0]) - rms(left[1])).toFixed(1) + ' dB')

	const front = await hear(at(0, 1.7, -4))
	const back = await hear(at(0, 1.7, 4))
	const tone = Math.abs(treble(front[0]) - rms(front[0]) - (treble(back[0]) - rms(back[0])))
	check('front and back differ in tone', tone > 1, tone.toFixed(1) + ' dB')

	const near = await hear({ ...at(0, 1.7, -2), reach: 2 })
	const far = await hear({ ...at(0, 1.7, -16), reach: 2 })
	const fall = rms(near[0]) - rms(far[0])
	check('8 times the distance costs 15 to 24 dB', fall > 15 && fall < 24, fall.toFixed(1) + ' dB')

	const hidden = await hear({ ...at(0, 1.7, -4), occlusion: 1 })
	const muffled = treble(front[0]) - treble(hidden[0])
	const lost = rms(front[0]) - rms(hidden[0])
	check('cover removes treble more than level', muffled > lost + 6 && lost > 5, `treble −${muffled.toFixed(1)} dB, level −${lost.toFixed(1)} dB`)

	const expected = kit.reverbTime(ROOM)
	const ringing = await hear({ ...at(0, 1.7, -4), volume: 0.5 }, { room: ROOM, seconds: 0.4 + expected * 1.2, duration: 0.05 })
	// Fit the decay between two windows of the tail.
	const t1 = 0.4 + expected * 0.15
	const t2 = 0.4 + expected * 0.65
	const drop = rms(ringing[0], t1, t1 + 0.12) - rms(ringing[0], t2, t2 + 0.12)
	const measured = (60 * (t2 - t1)) / drop
	check('echo length matches the room', Math.abs(measured / expected - 1) < 0.25, `${measured.toFixed(2)} s, expected ${expected.toFixed(2)} s`)

	const dry = (d) => hear({ ...at(0, 1.7, -d) })
	const wet = (d) => hear({ ...at(0, 1.7, -d) }, { room: ROOM })
	const share = async (d) => rms((await wet(d))[0], 0.66, 0.95) - rms((await dry(d))[0])
	const change = (await share(16)) - (await share(2))
	check('distant sounds are relatively more echoey', change > 4, '+' + change.toFixed(1) + ' dB')

	const loud = await hear(undefined, { setup: (sound) => { for (let i = 0; i < 24; i++) sound.play('noise', { volume: 2, delay: 0.3, wet: 0 }) } })
	let peak = 0
	for (const value of loud[0]) peak = Math.max(peak, Math.abs(value))
	check('24 loud sounds at once stay controlled', peak <= 1, 'peak ' + peak.toFixed(2))

	const audio = new OfflineAudioContext(2, RATE, RATE)
	const sound = kit.makeAudio(audio, { voices: 8 })
	sound.add('noise', audio.createBuffer(1, RATE, RATE))
	for (let i = 0; i < 50; i++) sound.play('noise', at(i, 0, 0))
	check('voices stay within the limit', sound.voices() <= 8, sound.voices() + ' of 8')

	const open = kit.occlusionBetween({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -9 }, () => true)
	const shut = kit.occlusionBetween({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -9 }, () => false)
	check('occlusion runs from 0 to 1', open === 0 && Math.abs(shut - 1) < 1e-9, open + ' to ' + shut.toFixed(2))
	return results
}, code)
await browser.close()
for (const { name, pass, detail } of results) console.log(pass ? 'ok  ' : 'FAIL', name + ':', detail)
if (results.some(({ pass }) => !pass)) process.exitCode = 1
