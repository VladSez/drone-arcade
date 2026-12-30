#!/usr/bin/env node
// Plays the same game events through two versions of a game's audio module,
// offline, and compares how loud each one is in each ear.
//
//   node compare-mix.mjs <dev server origin> <events.mjs> [--save folder]
//
// events.mjs runs in the page and exports:
//   before, after   URLs of the two modules, such as '/src/audio-old.ts'
//   start(audio)    creates the module's AudioContext, as the first click does
//   events          { name: { before(audio) {}, after(audio) {} } }
//
// --save writes each event as '<name> before.wav' and '<name> after.wav', to listen to.
//
// Every event gets a fresh copy of the module. Needs Playwright in the current folder.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { save: { type: 'string' } } })
const [origin, script] = positionals
if (!script) {
	console.error('Usage: compare-mix.mjs <origin> <events.mjs>')
	process.exit(2)
}
const { chromium } = createRequire(join(process.cwd(), 'noop.js'))('playwright')
let stalls = 0
const limit = setTimeout(() => {
	console.error('Not finished after 75 seconds. Compare fewer events, or check that the modules load.')
	process.exit(2)
}, 75_000)
const code = readFileSync(script, 'utf8')
/** Pages share nothing, so events can run side by side. Each page takes every nth one. */
const PAGES = Math.max(1, Math.min(6, availableParallelism() - 2))
const parts = await Promise.all(Array.from({ length: PAGES }, (_, part) => attempt(part)))
clearTimeout(limit)
const rows = parts.flat().sort((a, b) => a.order - b.order)

/**
 * On a busy machine, Chromium sometimes never finishes an offline render that
 * uses HRTF, and the page stays stuck. Live sound isn't affected. A fresh
 * browser gives the same numbers, so start that part again.
 */
async function attempt(part) {
	for (let tries = 1; ; tries++) {
		// Chromium slows timers down in pages that aren't in front.
		const browser = await chromium.launch({
			args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
		})
		try {
			return await measure(browser, part)
		} catch (error) {
			if (!String(error).includes('STALLED') || tries === 4) throw error
			stalls++
		} finally {
			await browser.close()
		}
	}
}

async function measure(browser, part) {
	const page = await browser.newPage()
	// A blank page on the same origin, so the game itself doesn't start.
	await page.route('**/__mix', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
	await page.goto(new URL('/__mix', origin).href)
	return page.evaluate(async ([code, part, pages, save]) => {
	const plan = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
	// Every random choice comes out the same, so both versions play alike.
	Math.random = () => 0.5
	const RATE = 48000
	const SECONDS = 4
	let count = 0
	// Recordings count as ready once nothing has been loading or decoding for a moment.
	let busy = 0
	let changed = 0
	const track = (work) => {
		busy++
		const done = () => {
			busy--
			changed = performance.now()
		}
		work.then(done, done)
		return work
	}
	const settle = async () => {
		changed = performance.now()
		while (busy || performance.now() - changed < 150) await new Promise((next) => setTimeout(next, 25))
	}
	const load = window.fetch
	window.fetch = (...input) => track(load(...input))
	async function render(url, event) {
		const audio = new OfflineAudioContext(2, RATE * SECONDS, RATE)
		const decode = audio.decodeAudioData.bind(audio)
		// Finish decoding in the order asked, so both versions number their takes alike.
		let last = Promise.resolve()
		audio.decodeAudioData = (...input) => {
			const buffer = decode(...input)
			last = last.then(() => buffer, () => buffer)
			return track(last)
		}
		window.AudioContext = function () {
			return audio
		}
		const module = await import(new URL(url, location.origin).href + '?mix=' + count++)
		await settle()
		await plan.start(module)
		await settle()
		// Give the listener half a second to settle before the event. Setting the clock
		// schedules it ahead, so the render never has to pause.
		Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => 0.5 })
		event(module)
		delete audio.currentTime
		const out = await Promise.race([audio.startRendering(), new Promise((next) => setTimeout(next, 4000))])
		if (!out) throw new Error('STALLED ' + url)
		const ears = [out.getChannelData(0), out.getChannelData(1)]
		const window_ = RATE * 0.3
		let best = 0
		let levels = [0, 0]
		let peak = 0
		for (let from = RATE * 0.5; from + window_ <= out.length; from += RATE * 0.05) {
			const sums = ears.map((samples) => {
				let sum = 0
				for (let i = from; i < from + window_; i++) {
					sum += samples[i] ** 2
					peak = Math.max(peak, Math.abs(samples[i]))
				}
				return sum / window_
			})
			if (sums[0] + sums[1] <= best) continue
			best = sums[0] + sums[1]
			levels = sums
		}
		const encode = ([left, right]) => {
			const view = new DataView(new ArrayBuffer(44 + left.length * 4))
			const text = (at, value) => [...value].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)))
			text(0, 'RIFF')
			view.setUint32(4, 36 + left.length * 4, true)
			text(8, 'WAVEfmt ')
			view.setUint32(16, 16, true)
			view.setUint16(20, 1, true)
			view.setUint16(22, 2, true)
			view.setUint32(24, RATE, true)
			view.setUint32(28, RATE * 4, true)
			view.setUint16(32, 4, true)
			view.setUint16(34, 16, true)
			text(36, 'data')
			view.setUint32(40, left.length * 4, true)
			for (let i = 0; i < left.length; i++)
				for (const [ear, samples] of [left, right].entries())
					view.setInt16(44 + i * 4 + ear * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true)
			let binary = ''
			for (const byte of new Uint8Array(view.buffer)) binary += String.fromCharCode(byte)
			return btoa(binary)
		}
		const db = (value) => 10 * Math.log10(Math.max(1e-12, value))
		return { level: db(best / 2), side: db(levels[1]) - db(levels[0]), peak, wav: save ? encode(ears) : '' }
	}
	const rows = []
	// One at a time: the page has a single AudioContext to hand out.
	for (const [order, [name, event]] of Object.entries(plan.events).entries())
		if (order % pages === part) rows.push({ order, name, before: await render(plan.before, event.before), after: await render(plan.after, event.after) })
	return rows
	}, [code, part, PAGES, Boolean(values.save)])
}
if (values.save) {
	mkdirSync(values.save, { recursive: true })
	for (const { name, before, after } of rows)
		for (const [version, { wav }] of Object.entries({ before, after }))
			writeFileSync(join(values.save, `${name} ${version}.wav`), Buffer.from(wav, 'base64'))
}
const width = Math.max(...rows.map(({ name }) => name.length))
console.log('Level: loudest 0.3 s. Side: right ear minus left ear.')
for (const { name, before, after } of rows) {
	const change = after.level - before.level
	console.log(
		`${Math.abs(change) > 3 ? 'LOOK' : 'ok  '} ${name.padEnd(width)}  level ${before.level.toFixed(1)} → ${after.level.toFixed(1)} dB (${change >= 0 ? '+' : ''}${change.toFixed(1)}), ` +
			`side ${before.side.toFixed(1)} → ${after.side.toFixed(1)} dB, peak ${before.peak.toFixed(2)} → ${after.peak.toFixed(2)}`,
	)
}
const changes = rows.map(({ before, after }) => after.level - before.level).sort((a, b) => a - b)
if (stalls) console.log(`Chromium stalled ${stalls} times. Those events were measured again.`)
console.log(`Median change ${changes[Math.floor(changes.length / 2)].toFixed(1)} dB.`)
