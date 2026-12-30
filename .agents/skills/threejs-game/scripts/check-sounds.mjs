#!/usr/bin/env node
// Finds faults in sound files that are easy to miss without listening:
// near-silent takes, silence before the hit, clipping and clicks at loop points.
//
//   node check-sounds.mjs <folder|file...> [--pictures spectrograms]
//
// Names containing "loop" are also checked for a clean loop. Needs ffmpeg.
import { execFile } from 'node:child_process'
import { mkdirSync, readdirSync, statSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'

const run = promisify(execFile)
const { values, positionals } = parseArgs({ allowPositionals: true, options: { pictures: { type: 'string' } } })
const files = positionals.flatMap((path) =>
	statSync(path).isDirectory()
		? readdirSync(path).filter((name) => /\.(wav|mp3|ogg|flac|m4a)$/i.test(name)).map((name) => join(path, name))
		: [path],
)
if (!files.length) {
	console.error('Usage: check-sounds.mjs <folder|file...> [--pictures folder]')
	process.exit(2)
}
const db = (value) => 20 * Math.log10(Math.max(1e-6, value))

async function check(path) {
	const name = basename(path)
	const probe = await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels,sample_rate', '-of', 'json', path])
	const { channels, sample_rate } = JSON.parse(probe.stdout).streams[0]
	const RATE = Number(sample_rate)
	// Keep the channels and rate as they are: mixing or resampling invents peaks.
	const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', path, '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1 << 30 })
	const all = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength - (stdout.byteLength % 4)))
	const samples = new Float32Array(Math.floor(all.length / channels))
	let peak = 0
	let clipped = 0
	for (let c = 0; c < channels; c++) {
		let flat = 0
		for (let i = 0; i < samples.length; i++) {
			const value = all[i * channels + c]
			samples[i] += value / channels
			peak = Math.max(peak, Math.abs(value))
			// One sample at full scale is a normalised peak. A run of them is clipping.
			flat = Math.abs(value) > 0.999 ? flat + 1 : 0
			if (flat >= 3) clipped++
		}
	}
	const window = Math.round(RATE * 0.05)
	const levels = []
	for (let i = 0; i + window <= samples.length; i += window) {
		let sum = 0
		for (let j = i; j < i + window; j++) sum += samples[j] ** 2
		levels.push(Math.sqrt(sum / window))
	}
	const loudest = Math.max(0, ...levels)
	let lead = 0
	const quiet = samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0) * 0.05
	while (lead < samples.length && Math.abs(samples[lead]) < quiet) lead++
	const loop = /loop/i.test(name)
	const faults = []
	if (loudest < 0.02) faults.push('almost silent: ask for "loud, clear, close-up" and a closer microphone')
	if (clipped > 20) faults.push(clipped + ' clipped samples')
	if (!loop && lead / RATE > 0.08) faults.push(`${Math.round((1000 * lead) / RATE)} ms before the sound starts: trim it`)
	if (loop) {
		// Compare the jump where the end meets the start with ordinary steps nearby.
		const last = samples.length - 1
		const jump = Math.abs(samples[0] - samples[last])
		let usual = 0
		for (let i = 1; i < 2000; i++) usual = Math.max(usual, Math.abs(samples[i] - samples[i - 1]), Math.abs(samples[last - i] - samples[last - i + 1]))
		if (jump > Math.max(0.01, usual * 1.5)) faults.push('clicks where the loop restarts: crossfade the ends')
		const count = Math.min(levels.length, 6)
		const mean = (list) => list.reduce((sum, value) => sum + value, 0) / Math.max(1, list.length)
		const step = db(mean(levels.slice(0, count))) - db(mean(levels.slice(-count)))
		if (Math.abs(step) > 4) faults.push(`level jumps ${Math.abs(step).toFixed(0)} dB where the loop restarts`)
	}
	if (values.pictures) {
		mkdirSync(values.pictures, { recursive: true })
		await run('ffmpeg', ['-v', 'error', '-y', '-i', path, '-lavfi', 'showspectrumpic=s=900x360:legend=1:scale=log', join(values.pictures, name + '.png')])
	}
	return { name, line: `${(samples.length / RATE).toFixed(2)} s, peak ${db(peak).toFixed(1)} dB, loudest ${db(loudest).toFixed(1)} dB`, faults }
}

const queue = [...files].sort()
const results = []
await Promise.all(
	Array.from({ length: Math.min(8, availableParallelism()) }, async () => {
		for (let path = queue.shift(); path; path = queue.shift()) {
			try {
				results.push(await check(path))
			} catch (error) {
				results.push({ name: basename(path), line: 'unreadable', faults: [String(error.stderr ?? error).trim().split('\n')[0]] })
			}
		}
	}),
)
results.sort((a, b) => (a.name < b.name ? -1 : 1))
for (const { name, line, faults } of results) console.log(`${faults.length ? 'LOOK' : 'ok  '} ${name}: ${line}${faults.map((fault) => '\n       ' + fault).join('')}`)
const bad = results.filter(({ faults }) => faults.length).length
console.log(`${results.length} files, ${bad} to look at.`)
if (values.pictures) console.log('Spectrograms:', resolve(values.pictures))
if (bad) process.exitCode = 1
