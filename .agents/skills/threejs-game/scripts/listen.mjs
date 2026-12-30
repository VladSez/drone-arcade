#!/usr/bin/env node
// Has GPT-6.3 Astra listen to sound files, through the user's own Codex login.
//
//   node listen.mjs <file...> [--ask "question"] [--names] [--effort low] [--limit 100]
//
// The files are uploaded to OpenAI and use the ChatGPT plan's Codex allowance,
// so get the user's agreement first. Clips are sent as "Clip 1", "Clip 2" and so
// on, because a model that knows the name tends to hear what the name says.
// --names sends the names too, for judging a clip against what it's meant to be.
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

const { values, positionals: files } = parseArgs({
	allowPositionals: true,
	options: {
		ask: {
			type: 'string',
			default:
				'For each clip, say in one or two sentences what you hear: the likely source, the number of events, dry or echoing, and any fault such as clicks, distortion, hiss, music, a cut-off end or a late start.',
		},
		names: { type: 'boolean', default: false },
		model: { type: 'string', default: 'gpt-6.3-astra' },
		effort: { type: 'string', default: 'low' },
		limit: { type: 'string', default: '100' },
	},
})
const missing = files.filter((file) => !existsSync(file))
if (!files.length || missing.length) {
	console.error(missing.length ? 'Not found: ' + missing.join(', ') : 'Usage: listen.mjs <file...> [--ask "question"]')
	process.exit(2)
}

const folder = mkdtempSync(join(tmpdir(), 'listen-'))
const input = [{ type: 'text', text: 'Listen to these recordings with your own hearing. Do not run commands or use tools. If no audio reaches you, say only: NO AUDIO.\n\n' + values.ask, text_elements: [] }]
files.forEach((file, i) => {
	const path = join(folder, 'clip-' + (i + 1) + extname(file))
	copyFileSync(file, path)
	input.push({ type: 'text', text: `Clip ${i + 1}${values.names ? ', named ' + basename(file) : ''}:`, text_elements: [] }, { type: 'localAudio', path })
	console.log(`Clip ${i + 1}: ${basename(file)}`)
})

// Codex 0.172 accepts audio but silently drops it; the 0.180 alpha in the ChatGPT
// app delivers it. Set CODEX to use another copy.
const bundled = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
const program = process.env.CODEX ?? (existsSync(bundled) ? bundled : 'codex')
const codex = spawn(program, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] })
let next = 1
const waiting = new Map()
const send = (message) => codex.stdin.write(JSON.stringify(message) + '\n')
const request = (method, params) =>
	new Promise((resolve, reject) => {
		waiting.set(next, { resolve, reject })
		send({ id: next++, method, params })
	})
function finish(code, message) {
	if (message) console.error(message)
	codex.kill()
	rmSync(folder, { recursive: true, force: true })
	process.exit(code)
}
setTimeout(() => finish(1, `No answer after ${values.limit} s. Send fewer clips.`), Number(values.limit) * 1000)
codex.on('error', () => finish(1, 'Codex CLI not found. Install it and run codex login.'))
codex.on('exit', () => finish(1, 'Codex stopped unexpectedly.'))

let heard = false
createInterface({ input: codex.stdout }).on('line', (line) => {
	let message
	try {
		message = JSON.parse(line)
	} catch {
		return
	}
	const { id, method, params, result, error } = message
	if (id !== undefined && !method) {
		const call = waiting.get(id)
		waiting.delete(id)
		return error ? call?.reject(new Error(error.message)) : call?.resolve(result)
	}
	// Nothing here needs an approval, so refuse whatever is asked.
	if (id !== undefined) return send({ id, error: { code: -32601, message: 'Not available' } })
	if (method === 'item/completed' && params.item.type === 'agentMessage') {
		heard = !params.item.text.includes('NO AUDIO')
		console.log('\n' + params.item.text)
		if (!heard) console.error('The audio was dropped on the way. Update Codex or the ChatGPT app.')
	}
	if (method === 'error' && !params.willRetry) finish(1, params.error?.message ?? 'Codex reported an error')
	if (method === 'turn/completed') {
		const failed = params.turn.error?.message
		finish(failed || !heard ? 1 : 0, failed)
	}
})

try {
	await request('initialize', { clientInfo: { name: 'listen', title: null, version: '1.0.0' }, capabilities: null })
	send({ method: 'initialized' })
	const { thread } = await request('thread/start', { model: values.model, cwd: folder, sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true })
	await request('turn/start', { threadId: thread.id, input, effort: values.effort })
} catch (error) {
	finish(1, error.message)
}
