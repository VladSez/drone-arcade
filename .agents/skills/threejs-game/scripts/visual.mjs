#!/usr/bin/env node
// Visual checks for a Three.js game, driven through a study page.
//
//   node visual.mjs shoot  <url> --out shots [--poses poses.json]
//   node visual.mjs diff   <before.png|dir> <after.png|dir> [--out diff] [--max 0.5]
//   node visual.mjs seam   <url> --from x,y,z --to x,y,z [--step 0.00001] [--out seam]
//   node visual.mjs timing <url> [--frames 240] [--poses poses.json]
//
// Shared options: --size 1280x720  --headed  --wait 60 (seconds until ready)
//
// Needs only Playwright, found from the current folder. The page must expose
// window.study; see references/verify.md for the contract.
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		out: { type: 'string' },
		poses: { type: 'string' },
		size: { type: 'string', default: '1280x720' },
		from: { type: 'string' },
		to: { type: 'string' },
		step: { type: 'string', default: '0.00001' },
		max: { type: 'string', default: '0.5' },
		frames: { type: 'string', default: '240' },
		wait: { type: 'string', default: '60' },
		headed: { type: 'boolean', default: false },
	},
})
const [command, ...rest] = positionals

function fail(message) {
	console.error(message)
	process.exit(2)
}

async function launch() {
	const find = createRequire(join(process.cwd(), 'noop.js'))
	let playwright
	for (const name of ['playwright', '@playwright/test', 'playwright-core']) {
		try {
			playwright = find(name)
			break
		} catch {}
	}
	if (!playwright) fail('Playwright not found from ' + process.cwd())
	// Without a GPU, Chromium needs these to draw WebGL in software.
	const software = process.platform === 'linux' && !existsSync('/dev/dri')
	return playwright.chromium.launch({
		headless: !values.headed,
		args: [
			'--autoplay-policy=no-user-gesture-required',
			...(software
				? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
				: ['--ignore-gpu-blocklist']),
		],
	})
}

async function open(browser, url) {
	if (!url) fail('Missing URL')
	const [width, height] = values.size.split('x').map(Number)
	const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
	const problems = []
	page.on('pageerror', (error) => problems.push(String(error)))
	page.on('console', (entry) => entry.type() === 'error' && problems.push(entry.text()))
	await page.goto(url)
	const timeout = Number(values.wait) * 1000
	try {
		await page.waitForFunction(() => window.study?.ready, undefined, { timeout })
	} catch {
		console.error(problems.join('\n'))
		fail('window.study.ready never became true. See references/verify.md.')
	}
	const gpu = await page.evaluate(() => {
		const gl = document.createElement('canvas').getContext('webgl2')
		const info = gl?.getExtension('WEBGL_debug_renderer_info')
		return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown'
	})
	return { page, problems, gpu, software: /swiftshader|llvmpipe|software/i.test(gpu) }
}

/** Draws one still pose, twice where temporal effects need a second frame. */
async function capture(page, pose, path) {
	const data = await page.evaluate(async (pose) => {
		await window.study.pose(pose)
		const canvas = window.study.canvas ?? document.querySelector('canvas')
		// Read back in the same task as the draw: the buffer is cleared after it.
		await window.study.draw()
		return canvas.toDataURL('image/png')
	}, pose)
	const bytes = Buffer.from(data.split(',')[1], 'base64')
	if (path) writeFileSync(path, bytes)
	return bytes
}

/** Compares two PNGs in the browser, so no image library is needed. */
async function compare(page, before, after) {
	return page.evaluate(
		async ([a, b]) => {
			const load = async (data) => {
				const image = new Image()
				image.src = 'data:image/png;base64,' + data
				await image.decode()
				const canvas = new OffscreenCanvas(image.width, image.height)
				const context = canvas.getContext('2d', { willReadFrequently: true })
				context.drawImage(image, 0, 0)
				return context.getImageData(0, 0, image.width, image.height)
			}
			const [first, second] = await Promise.all([load(a), load(b)])
			if (first.width !== second.width || first.height !== second.height)
				return { error: 'The images have different sizes' }
			const { width, height } = first
			const heat = new OffscreenCanvas(width, height)
			const context = heat.getContext('2d')
			const picture = context.createImageData(width, height)
			let changed = 0
			let sum = 0
			let worst = 0
			let light = 0
			let box = [width, height, -1, -1]
			for (let i = 0; i < first.data.length; i += 4) {
				let delta = 0
				for (let c = 0; c < 3; c++) {
					const difference = second.data[i + c] - first.data[i + c]
					delta = Math.max(delta, Math.abs(difference))
					light += difference
				}
				sum += delta
				worst = Math.max(worst, delta)
				// Below 8 of 255 is dithering and rounding, which nobody sees.
				if (delta > 8) {
					changed++
					const x = (i / 4) % width
					const y = Math.floor(i / 4 / width)
					box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]
				}
				const grey = (first.data[i] + first.data[i + 1] + first.data[i + 2]) / 9
				picture.data[i] = Math.min(255, grey + delta * 6)
				picture.data[i + 1] = picture.data[i + 2] = grey
				picture.data[i + 3] = 255
			}
			context.putImageData(picture, 0, 0)
			const blob = await heat.convertToBlob({ type: 'image/png' })
			const bytes = new Uint8Array(await blob.arrayBuffer())
			let text = ''
			for (const byte of bytes) text += String.fromCharCode(byte)
			const pixels = width * height
			return {
				percent: (100 * changed) / pixels,
				mean: sum / pixels,
				worst,
				brighter: light / (pixels * 3),
				box: changed ? box : null,
				heat: btoa(text),
			}
		},
		[before.toString('base64'), after.toString('base64')],
	)
}

function report(name, result) {
	if (result.error) return console.log(name + ': ' + result.error)
	console.log(
		`${name}: ${result.percent.toFixed(3)}% of pixels changed, mean ${result.mean.toFixed(2)}, ` +
			`worst ${result.worst}/255, brightness ${result.brighter >= 0 ? '+' : ''}${result.brighter.toFixed(2)}` +
			(result.box ? `, within x ${result.box[0]}–${result.box[2]}, y ${result.box[1]}–${result.box[3]}` : ''),
	)
}

function readPoses() {
	if (!values.poses) return { current: null }
	return JSON.parse(readFileSync(values.poses, 'utf8'))
}

const point = (text, name) => {
	const numbers = text?.split(',').map(Number)
	if (numbers?.length !== 3 || numbers.some(Number.isNaN)) fail(`--${name} needs x,y,z`)
	return numbers
}

async function shoot(browser) {
	const { page, problems, gpu } = await open(browser, rest[0])
	const out = values.out ?? 'shots'
	mkdirSync(out, { recursive: true })
	console.log('Renderer:', gpu)
	for (const [name, pose] of Object.entries(readPoses())) {
		const path = join(out, name + '.png')
		await capture(page, pose, path)
		console.log(resolve(path))
	}
	if (problems.length) {
		console.error('Page errors:\n' + problems.join('\n'))
		process.exitCode = 1
	}
}

async function diff(browser) {
	const [before, after] = rest
	if (!before || !after) fail('diff needs two images or two folders')
	const page = await browser.newPage()
	const folder = statSync(before).isDirectory()
	const pairs = folder
		? readdirSync(before)
				.filter((name) => name.endsWith('.png'))
				.map((name) => [join(before, name), join(after, name)])
		: [[before, after]]
	const out = values.out ?? 'diff'
	mkdirSync(out, { recursive: true })
	for (const [a, b] of pairs) {
		if (!existsSync(b)) {
			console.log(basename(a) + ': missing after')
			process.exitCode = 1
			continue
		}
		const result = await compare(page, readFileSync(a), readFileSync(b))
		report(basename(a), result)
		if (result.heat) writeFileSync(join(out, basename(a)), Buffer.from(result.heat, 'base64'))
		if (result.error || result.percent > Number(values.max)) process.exitCode = 1
	}
	console.log('Heat maps (red = changed):', resolve(out))
}

/**
 * Steps a hair's breadth across a threshold. Nothing visible should change, so
 * any difference is a visibility, probe, fog or reflection switch popping.
 */
async function seam(browser) {
	const from = point(values.from, 'from')
	const to = point(values.to, 'to')
	const step = Number(values.step)
	const { page } = await open(browser, rest[0])
	const out = values.out ?? 'seam'
	mkdirSync(out, { recursive: true })
	const delta = to.map((value, i) => value - from[i])
	const length = Math.hypot(...delta)
	if (!length) fail('--from and --to must differ')
	const unit = delta.map((value) => value / length)
	const middle = from.map((value, i) => (value + to[i]) / 2)
	const at = (offset) => middle.map((value, i) => value + unit[i] * offset)
	// Yaw 0 looks along -Z, as a Three.js camera does.
	const ahead = Math.atan2(-unit[0], -unit[2])
	for (const [name, yaw] of [['forward', ahead], ['back', ahead + Math.PI], ['left', ahead + Math.PI / 2], ['right', ahead - Math.PI / 2]]) {
		const shots = []
		for (const [side, offset] of [['before', -step], ['after', step]])
			shots.push(await capture(page, { position: at(offset), yaw, pitch: 0 }, join(out, `${name}-${side}.png`)))
		const result = await compare(page, ...shots)
		report(name, result)
		if (result.heat) writeFileSync(join(out, name + '-diff.png'), Buffer.from(result.heat, 'base64'))
		if (result.error || result.percent > Number(values.max)) process.exitCode = 1
	}
	console.log(process.exitCode ? 'Seam found.' : 'No seam.', resolve(out))
}

async function timing(browser) {
	const { page, gpu, software } = await open(browser, rest[0])
	console.log('Renderer:', gpu)
	for (const [name, pose] of Object.entries(readPoses())) {
		const times = await page.evaluate(
			async ([pose, frames]) => {
				await window.study.pose(pose)
				const canvas = window.study.canvas ?? document.querySelector('canvas')
				const gl = canvas.getContext('webgl2')
				const pixel = new Uint8Array(4)
				const times = []
				for (let i = 0; i < frames + 10; i++) {
					await new Promise(requestAnimationFrame)
					const start = performance.now()
					await window.study.draw(1 / 60)
					// Reading a pixel waits for the GPU, so this includes its work.
					gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
					if (i >= 10) times.push(performance.now() - start)
				}
				return times.sort((a, b) => a - b)
			},
			[pose, Number(values.frames)],
		)
		const at = (share) => times[Math.min(times.length - 1, Math.floor(times.length * share))].toFixed(1)
		console.log(`${name}: median ${at(0.5)} ms, 95% ${at(0.95)} ms, 99% ${at(0.99)} ms`)
	}
	if (software)
		console.log('Drawn in software, without a GPU: use these only to compare two builds on this machine, never as a frame rate.')
}

const commands = { shoot, diff, seam, timing }
if (!commands[command]) fail('Usage: visual.mjs shoot|diff|seam|timing. See the top of this file.')
const browser = await launch()
try {
	await commands[command](browser)
} finally {
	await browser.close()
}
