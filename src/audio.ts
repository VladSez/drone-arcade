import { clearPath, FLOOR_SOLIDS } from './arena.ts'
import {
	type Point,
	type SoundOptions,
	makeAudio,
	occlusionBetween,
} from './spatial.ts'

let context: AudioContext | undefined
let sound: ReturnType<typeof makeAudio>
/** Synthesized stand-ins play here, without a position. */
let output: GainNode
let noise: AudioBuffer
let motor: OscillatorNode
let hum: GainNode
let muted = false
/** Matches the measured level of the stereo mix this replaced. */
const LOUDNESS = 0.68

/** Echo added to recordings made without any. The others already hold a hall. */
const DRY = 0.3
/** Muffles threats behind cover without hiding them. */
const COVERED = 0.6
let obstacles = FLOOR_SOLIDS
const ears = { x: 0, y: 0, z: 0 }

// Recording volumes, set to sit level with the synthesized sounds they replace.
const SHOTGUN = 1.9
const PUMP = 0.28
const BLAST = 2.4
const FAR_BLAST = 2.3
const RIFLE = 0.9

/** Recordings by name, each with a few takes: sounds/rifle-shot-2.wav. */
const recordings = new Map<string, Promise<ArrayBuffer>[]>()
const files = import.meta.glob<string>(
	['../sounds/*.wav', '../sounds/combat-loop.mp3'],
	{
		eager: true,
		query: '?url',
		import: 'default',
	},
)
for (const [path, url] of Object.entries(files)) {
	const name = path.replace(/^.*\//, '').replace(/(-\d+)?\.(wav|mp3)$/, '')
	const data = fetch(url).then((response) => {
		if (!response.ok) throw new Error(response.status + ' ' + url)
		return response.arrayBuffer()
	})
	// Handled in decode(); this stops an early failure being reported twice.
	data.catch(() => {})
	recordings.set(name, [...(recordings.get(name) ?? []), data])
}

/** Overdrive adds overtones to deep bass, so laptop speakers can play it. */
function overdrive(buffer: AudioBuffer, drive: number) {
	for (let c = 0; c < buffer.numberOfChannels; c++) {
		const samples = buffer.getChannelData(c)
		for (let i = 0; i < samples.length; i++)
			samples[i] = Math.tanh(drive * samples[i])
	}
}

function decode(audio: AudioContext) {
	for (const [name, list] of recordings) {
		for (const data of list) {
			data
				.then((bytes) => audio.decodeAudioData(bytes))
				.then((buffer) => {
					if (name === 'heartbeat-loop') overdrive(buffer, 6)
					sound.add(name, buffer)
				})
				.catch((error) => console.warn('Sound not loaded: ' + name, error))
		}
	}
}

/** Plays a random take of a recording, or returns false so the caller can synthesize instead. */
export function play(
	name: string,
	volume: number,
	{ at, ...options }: SoundOptions = {},
) {
	if (!context) return false
	return sound.play(name, {
		volume,
		at,
		reach: 1,
		wet: 0,
		occlusion: at && hidden(at),
		...options,
	})
}

function hidden(at: Point) {
	return (
		COVERED *
		occlusionBetween(ears, at, (from, to) => clearPath(from, to, obstacles))
	)
}

/** Moves the player's ears. Call once a frame. */
export function hear(
	position: Point,
	forward: Point,
	solids: typeof FLOOR_SOLIDS,
) {
	obstacles = solids
	if (!context) return
	ears.x = position.x
	ears.y = position.y
	ears.z = position.z
	sound.listen(position, forward)
}

/**
 * The score stays at the same level through reload breaks and fades on death.
 * With low health it drops back behind a racing heartbeat.
 */
export function surroundings(alive: boolean, hurt: boolean) {
	if (!context) return
	sound.loop('depot-loop', { volume: 0.3, bus: 'ambience' })
	sound.loop('combat-loop', {
		volume: !alive ? 0 : hurt ? 0.4 : 0.9,
		bus: 'music',
		fade: alive && !hurt ? 0.1 : 0.4,
	})
	const beat = sound.takes('heartbeat-loop')?.[0]
	// Overdrive already evened out the volume.
	if (beat)
		sound.loop('heartbeat-loop', {
			volume: alive && hurt ? 0.8 / sound.level(beat) : 0,
			rate: 1.15,
			bus: 'interface',
		})
}

let lever: { source: AudioBufferSourceNode; gain: GainNode } | undefined

/** A switch being forced down; letting go cuts the sound short. */
export function strain(holding: boolean) {
	if (!context || holding === Boolean(lever)) return
	if (lever) {
		lever.gain.gain.setTargetAtTime(0, context.currentTime, 0.03)
		lever.source.stop(context.currentTime + 0.2)
		lever = undefined
		return
	}
	const take = sound.takes('switch-hold')?.[0]
	if (!take) return
	const source = context.createBufferSource()
	source.buffer = take
	const gain = context.createGain()
	gain.gain.value = 0.45 * sound.level(take)
	source.connect(gain).connect(output)
	source.start()
	lever = { source, gain }
}

/** Silences everything continuous, for the menu. */
export function quiet() {
	rotors([], 0)
	strain(false)
	if (!context) return
	for (const name of sound.loops()) sound.loop(name, { volume: 0 })
}

/** The browser requires a user gesture before we can play sound. */
export function enableSound() {
	if (context) {
		void context.resume()
		return
	}
	context = new AudioContext()
	sound = makeAudio(context, { air: 0.14 })
	sound.master.gain.value = muted ? 0 : LOUDNESS
	// The hall, with its broken windows and roof.
	sound.setRoom({ size: [24, 10, 36], absorption: 0.08, open: 0.15 })
	output = sound.buses.sfx
	noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
	const samples = noise.getChannelData(0)
	for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
	motor = context.createOscillator()
	motor.type = 'sawtooth'
	const filter = context.createBiquadFilter()
	filter.frequency.value = 650
	hum = context.createGain()
	hum.gain.value = 0
	motor.connect(filter).connect(hum).connect(output)
	motor.start()
	decode(context)
}

export function toggleMute() {
	muted = !muted
	if (context) sound.setVolume('master', muted ? 0 : LOUDNESS)
	return muted
}

const motors = new Map<object, string>()
let motorCount = 0

/** Every drone hums from where it is. */
export function rotors(drones: { position: Point }[], time: number) {
	if (!context) return
	for (const [drone, id] of motors) {
		if (drones.some((other) => other === drone)) continue
		sound.stopLoop(id)
		motors.delete(drone)
	}
	let closest = 0
	for (const drone of drones) {
		const at = drone.position
		const proximity = Math.min(1, 7 / sound.distance(at))
		closest = Math.max(closest, proximity)
		if (!sound.has('drone-loop')) continue
		let id = motors.get(drone)
		if (!id) motors.set(drone, (id = 'drone-' + motorCount++))
		sound.loop('drone-loop', {
			id,
			at,
			volume: 0.3,
			reach: 7,
			rate: 0.9 + proximity * 0.16,
			occlusion: hidden(at),
			wet: DRY,
		})
	}
	if (sound.has('drone-loop')) closest = 0
	const now = context.currentTime
	motor.frequency.setTargetAtTime(
		90 + closest * 96 + 8 * Math.sin(time * 17),
		now,
		0.05,
	)
	hum.gain.setTargetAtTime(
		closest * (0.12 + 0.035 * Math.sin(time * 74)),
		now,
		0.04,
	)
}

export function tone(
	start: number,
	end: number,
	duration: number,
	volume: number,
	delay = 0,
) {
	if (!context) return
	const time = context.currentTime + delay
	const osc = context.createOscillator()
	const gain = context.createGain()
	osc.frequency.setValueAtTime(start, time)
	osc.frequency.exponentialRampToValueAtTime(end, time + duration)
	gain.gain.setValueAtTime(volume, time)
	gain.gain.exponentialRampToValueAtTime(0.0001, time + duration)
	osc.connect(gain).connect(output)
	osc.start(time)
	osc.stop(time + duration)
}

export function burst(
	frequency: number,
	duration: number,
	volume: number,
	delay = 0,
) {
	if (!context) return
	const time = context.currentTime + delay
	const source = context.createBufferSource()
	source.buffer = noise
	const filter = context.createBiquadFilter()
	filter.type = 'lowpass'
	filter.frequency.setValueAtTime(frequency, time)
	filter.frequency.exponentialRampToValueAtTime(
		frequency * 0.12,
		time + duration,
	)
	const gain = context.createGain()
	gain.gain.setValueAtTime(volume, time)
	gain.gain.exponentialRampToValueAtTime(0.0001, time + duration)
	source.connect(filter).connect(gain).connect(output)
	source.start(time, Math.random() * 0.4)
	source.stop(time + duration)
}

/** The player's own shot, then the pump inside the firing cooldown. */
export function shotgun() {
	if (!play('shotgun-shot', SHOTGUN)) {
		burst(6300, 0.36, 1.45)
		burst(850, 1.4, 0.63, 0.06)
		tone(174, 35, 0.31, 1.1)
	}
	if (!play('shotgun-pump', PUMP, { delay: 0.3, wet: 0.1 })) {
		burst(2700, 0.16, 0.35, 0.3)
		burst(4400, 0.13, 0.42, 0.52)
	}
	play('shell-casing', 0.25, { delay: 0.85, wet: 0.2 })
}

/** Pressure wave, burning body, then wreckage landing. Distance removes the sharp edge. */
export function explosion(at: Point, smaller = 1) {
	if (!context) return
	const distance = sound.distance(at)
	const near = smaller / (1 + distance * 0.09)
	const close = distance < 14 * smaller
	if (
		play(
			close ? 'explosion-near' : 'explosion-far',
			(close ? BLAST : FAR_BLAST) * smaller,
			{ at, rolloff: 0.09, priority: 2 },
		)
	)
		return
	burst(1200 + 6800 * near, 0.13, 1.3 * near)
	burst(950, 1.5, 1.35 * near, 0.015)
	burst(260, 2.1, 1.1 * near, 0.05)
	tone(118, 27, 0.95, 1.15 * near)
	for (let i = 0; i < 7; i++) {
		const delay = 0.35 + Math.random() * 1.1
		const pitch = 900 + Math.random() * 2600
		tone(pitch, pitch * 0.62, 0.06, 0.07 * near, delay)
		burst(5200, 0.05, 0.22 * near, delay)
	}
}

/** The drone's motors spool up before it commits. */
export function spool(at: Point) {
	if (play('drone-warning', 0.4, { at, rolloff: 0.08, priority: 3, wet: DRY }))
		return
	tone(580, 1260, 0.22, 0.13)
	tone(800, 1580, 0.16, 0.08, 0.17)
}

/** A dive covers about 13 metres a second, and is loudest as it arrives. */
export function dive(at: Point) {
	const last = context ? Math.max(0.3, sound.distance(at) / 13) : 0
	if (
		play('drone-dive', 0.55, { at, rolloff: 0.08, priority: 3, wet: DRY, last })
	)
		return
	tone(1300, 170, 0.16, 0.2)
}

/** Volume at a distance, for synthesized sounds. */
function falloff(at: Point, rolloff: number) {
	return context ? 1 / (1 + sound.distance(at) * rolloff) : 0
}

/** Steel feet: light claws for a hound, a slow heavy tread for a sentinel. */
export function footfall(heavy: boolean, at: Point) {
	const near = falloff(at, 0.16)
	if (
		play(heavy ? 'sentinel-step' : 'hound-step', heavy ? 0.75 : 0.4, {
			at,
			rolloff: 0.16,
			wet: DRY,
		})
	)
		return
	if (heavy) {
		burst(420, 0.17, 0.75 * near)
		tone(88, 44, 0.13, 0.5 * near)
		tone(620, 390, 0.17, 0.045 * near, 0.07)
		burst(3600, 0.04, 0.14 * near, 0.03)
	} else {
		burst(4600, 0.03, 0.24 * near)
		burst(900, 0.05, 0.2 * near, 0.012)
	}
}

export function landing(heavy: boolean, at: Point) {
	const near = falloff(at, 0.112)
	if (
		play(heavy ? 'sentinel-land' : 'hound-land', heavy ? 1.1 : 0.7, {
			at,
			rolloff: 0.112,
		})
	)
		return
	burst(heavy ? 330 : 700, heavy ? 0.95 : 0.4, (heavy ? 1.5 : 0.8) * near)
	tone(heavy ? 84 : 130, 27, heavy ? 0.6 : 0.3, (heavy ? 1.1 : 0.5) * near)
	burst(4200, 0.12, 0.35 * near, 0.02)
	tone(410, 170, 0.4, 0.07 * near, 0.3)
}

/** A rising servo growl, just before the jump. */
export function snarl(at: Point) {
	const near = falloff(at, 0.16)
	if (play('hound-crouch', 0.9, { at, rolloff: 0.16, priority: 3, wet: DRY }))
		return
	tone(115, 330, 0.42, 0.32 * near)
	tone(173, 505, 0.42, 0.17 * near)
	burst(1700, 0.42, 0.24 * near)
}

export function leap(at: Point) {
	if (play('hound-leap', 0.8, { at, rolloff: 0.16, priority: 1, wet: DRY }))
		return
	burst(1500, 0.22, 0.4)
}

export function snap() {
	if (play('hound-bite', 0.8)) return
	burst(5200, 0.045, 0.9)
	tone(2100, 880, 0.05, 0.22)
	burst(760, 0.2, 0.7, 0.02)
}

/** The capacitor whine rises while the laser settles. */
export function charge(at: Point) {
	const near = falloff(at, 0.16)
	if (play('sentinel-aim', 0.7, { at, rolloff: 0.16, priority: 3, wet: DRY }))
		return
	tone(720, 1980, 0.95, 0.1 * near)
	tone(364, 1010, 0.95, 0.09 * near)
	tone(2640, 2640, 0.1, 0.11 * near, 0.89)
}

export function gunshot(at: Point) {
	const near = falloff(at, 0.096)
	if (play('rifle-shot', RIFLE, { at, rolloff: 0.096, priority: 2 })) return
	burst(7200, 0.09, 1.05 * near)
	burst(1300, 0.34, 0.6 * near, 0.01)
	tone(215, 48, 0.12, 0.65 * near)
}

/** Pellets ringing off steel that has not failed yet. */
export function ricochet(at: Point) {
	const near = falloff(at, 0.16)
	if (play('metal-hit', 0.9, { at, rolloff: 0.16, wet: DRY })) return
	tone(2850, 1450, 0.18, 0.13 * near)
	tone(1730, 1210, 0.24, 0.1 * near, 0.01)
	burst(5600, 0.07, 0.42 * near)
}

function blow() {
	tone(143, 31, 0.6, 1.05)
	burst(620, 0.3, 1.25)
	burst(2300, 0.16, 0.5, 0.035)
	tone(3900, 3780, 2.1, 0.035, 0.08)
}

/** A close body blow, with ringing ears and a slowing heartbeat afterwards. */
export function impact(health: number, blast: boolean) {
	if (health <= 0) play('player-death', 0.9, { delay: 0.12 })
	const recorded = blast ? play('player-blast', 1.1) : play('player-hit', 1.7)
	if (!recorded) blow()
	if (context && sound.has('heartbeat-loop')) return
	const beats = health < 50 ? 4 : 2
	for (let i = 0; i < beats; i++) {
		tone(66, 38, 0.17, 0.6, 0.6 + i * 0.8)
		tone(58, 34, 0.19, 0.42, 0.78 + i * 0.8)
	}
}
