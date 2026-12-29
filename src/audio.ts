let context: AudioContext | undefined
let output: GainNode
let noise: AudioBuffer
let motor: OscillatorNode
let hum: GainNode
let direction: StereoPannerNode
let muted = false

// Recording volumes, set to sit level with the synthesized sounds they replace.
const SHOTGUN = 1.9
const PUMP = 0.28
const BLAST = 2.4
const FAR_BLAST = 2.3
const RIFLE = 0.9

/** Recordings by name, each with a few takes: sounds/rifle-shot-2.wav. */
const recordings = new Map<string, Promise<ArrayBuffer>[]>()
const takes = new Map<string, AudioBuffer[]>()
const lastTake = new Map<string, AudioBuffer>()
const levels = new WeakMap<AudioBuffer, number>()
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

/** Takes are recorded at different volumes; even out their loudest moments. */
function level(buffer: AudioBuffer) {
	const samples = buffer.getChannelData(0)
	const step = Math.floor(buffer.sampleRate * 0.1)
	const sums: number[] = []
	for (let i = 0; i < samples.length; i++) {
		const index = Math.floor(i / step)
		sums[index] = (sums[index] ?? 0) + samples[i] ** 2
	}
	let loudest = 0
	for (let i = 0; i < sums.length; i++)
		loudest = Math.max(
			loudest,
			sums[i] + (sums[i + 1] ?? 0) + (sums[i + 2] ?? 0),
		)
	return 0.15 / Math.max(0.03, Math.sqrt(loudest / (step * 3)))
}

function decode(audio: AudioContext) {
	for (const [name, list] of recordings) {
		for (const data of list) {
			data
				.then((bytes) => audio.decodeAudioData(bytes))
				.then((buffer) => {
					levels.set(buffer, level(buffer))
					takes.set(name, [...(takes.get(name) ?? []), buffer])
				})
				.catch((error) => console.warn('Sound not loaded: ' + name, error))
		}
	}
}

/** Plays a random take of a recording, or returns false so the caller can synthesize instead. */
export function play(
	name: string,
	volume: number,
	{ cutoff = 20000, pan = 0, delay = 0, last = Infinity } = {},
) {
	const all = takes.get(name)
	if (!context || !all) return false
	const fresh = all.filter((take) => take !== lastTake.get(name))
	const choices = fresh.length ? fresh : all
	const take = choices[Math.floor(Math.random() * choices.length)]
	lastTake.set(name, take)
	const source = context.createBufferSource()
	source.buffer = take
	source.playbackRate.value = 0.96 + Math.random() * 0.08
	const filter = context.createBiquadFilter()
	filter.type = 'lowpass'
	filter.frequency.value = cutoff
	const gain = context.createGain()
	gain.gain.value = volume * (levels.get(take) ?? 1)
	const panner = context.createStereoPanner()
	panner.pan.value = pan
	source.connect(filter).connect(gain).connect(panner).connect(output)
	source.start(
		context.currentTime + delay,
		// Keep only the last seconds of a recording that builds to its end.
		Math.max(0, take.duration - last),
	)
	return true
}

const loops = new Map<
	string,
	{ source: AudioBufferSourceNode; gain: GainNode; panner: StereoPannerNode }
>()

/** Sets the volume of a continuous recording, or returns false if there is none. */
function loop(
	name: string,
	volume: number,
	{ pan = 0, rate = 1, fade = 0.08, drive = 0 } = {},
) {
	const take = takes.get(name)?.[0]
	if (!context || !take) return false
	let playing = loops.get(name)
	if (!playing) {
		const source = context.createBufferSource()
		source.buffer = take
		source.loop = true
		const gain = context.createGain()
		gain.gain.value = 0
		const panner = context.createStereoPanner()
		if (drive) {
			const shaper = context.createWaveShaper()
			shaper.curve = Float32Array.from({ length: 1025 }, (_, i) =>
				Math.tanh(drive * (i / 512 - 1)),
			)
			source.connect(shaper).connect(gain)
		} else source.connect(gain)
		gain.connect(panner).connect(output)
		source.start()
		playing = { source, gain, panner }
		loops.set(name, playing)
	}
	const now = context.currentTime
	// Overdrive already evens out the volume.
	const target = volume * (drive ? 1 : (levels.get(take) ?? 1))
	playing.gain.gain.setTargetAtTime(target, now, fade)
	playing.panner.pan.setTargetAtTime(pan, now, 0.05)
	playing.source.playbackRate.setTargetAtTime(rate, now, 0.05)
	return true
}

/**
 * The score stays at the same level through reload breaks and fades on death.
 * With low health it drops back behind a racing heartbeat.
 */
export function surroundings(alive: boolean, hurt: boolean) {
	loop('depot-loop', 0.3)
	loop('combat-loop', !alive ? 0 : hurt ? 0.4 : 0.9, {
		fade: alive && !hurt ? 0.1 : 0.4,
	})
	// The beat is nearly all deep bass. Overdrive adds overtones that laptop
	// speakers can play.
	loop('heartbeat-loop', alive && hurt ? 0.8 : 0, { rate: 1.15, drive: 6 })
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
	const take = takes.get('switch-hold')?.[0]
	if (!take) return
	const source = context.createBufferSource()
	source.buffer = take
	const gain = context.createGain()
	gain.gain.value = 0.45 * (levels.get(take) ?? 1)
	source.connect(gain).connect(output)
	source.start()
	lever = { source, gain }
}

/** Silences everything continuous, for the menu. */
export function quiet() {
	rotor(0, 0, 0)
	strain(false)
	for (const name of loops.keys()) loop(name, 0)
}

/** Air and clutter take the top off a distant sound. */
function muffle(distance: number) {
	return Math.max(1400, 20000 / (1 + distance * 0.14))
}

/** The browser requires a user gesture before we can play sound. */
export function enableSound() {
	if (context) {
		void context.resume()
		return
	}
	context = new AudioContext()
	output = context.createGain()
	output.gain.value = muted ? 0 : 0.56
	output
		.connect(context.createDynamicsCompressor())
		.connect(context.destination)
	noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
	const samples = noise.getChannelData(0)
	for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
	motor = context.createOscillator()
	motor.type = 'sawtooth'
	const filter = context.createBiquadFilter()
	filter.frequency.value = 650
	hum = context.createGain()
	hum.gain.value = 0
	direction = context.createStereoPanner()
	motor.connect(filter).connect(hum).connect(direction).connect(output)
	motor.start()
	decode(context)
}

export function toggleMute() {
	muted = !muted
	if (context)
		output.gain.setTargetAtTime(muted ? 0 : 0.56, context.currentTime, 0.01)
	return muted
}

export function rotor(proximity: number, pan: number, time: number) {
	if (!context) return
	const now = context.currentTime
	if (
		loop('drone-loop', 0.3 * proximity, {
			pan: pan * 0.8,
			rate: 0.9 + proximity * 0.16,
		})
	) {
		hum.gain.setTargetAtTime(0, now, 0.04)
		return
	}
	motor.frequency.setTargetAtTime(
		90 + proximity * 96 + 8 * Math.sin(time * 17),
		now,
		0.05,
	)
	direction.pan.setTargetAtTime(pan, now, 0.05)
	hum.gain.setTargetAtTime(
		proximity * (0.12 + 0.035 * Math.sin(time * 74)),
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
	if (!play('shotgun-pump', PUMP, { delay: 0.3 })) {
		burst(2700, 0.16, 0.35, 0.3)
		burst(4400, 0.13, 0.42, 0.52)
	}
	play('shell-casing', 0.25, { delay: 0.85 })
}

/** Pressure wave, burning body, then wreckage landing. Distance removes the sharp edge. */
export function explosion(distance: number, pan = 0) {
	const near = 1 / (1 + distance * 0.09)
	const close = distance < 14
	if (
		play(
			close ? 'explosion-near' : 'explosion-far',
			(close ? BLAST : FAR_BLAST) * near,
			{ cutoff: muffle(distance), pan },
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
export function spool(distance: number, pan = 0) {
	const near = falloff(distance * 0.5)
	if (play('drone-warning', 0.4 * near, { cutoff: muffle(distance), pan }))
		return
	tone(580, 1260, 0.22, 0.13)
	tone(800, 1580, 0.16, 0.08, 0.17)
}

/** A dive covers about 13 metres a second, and is loudest as it arrives. */
export function dive(distance: number, pan = 0) {
	const near = falloff(distance * 0.5)
	const last = Math.max(0.3, distance / 13)
	if (play('drone-dive', 0.55 * near, { cutoff: muffle(distance), pan, last }))
		return
	tone(1300, 170, 0.16, 0.2)
}

function falloff(distance: number) {
	return 1 / (1 + distance * 0.16)
}

/** Steel feet: light claws for a hound, a slow heavy tread for a sentinel. */
export function footfall(heavy: boolean, distance: number, pan = 0) {
	const near = falloff(distance)
	if (
		play(heavy ? 'sentinel-step' : 'hound-step', (heavy ? 0.75 : 0.4) * near, {
			cutoff: muffle(distance),
			pan,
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

export function landing(heavy: boolean, distance: number, pan = 0) {
	const near = falloff(distance * 0.7)
	if (
		play(heavy ? 'sentinel-land' : 'hound-land', (heavy ? 1.6 : 1) * near, {
			cutoff: muffle(distance),
			pan,
		})
	)
		return
	burst(heavy ? 330 : 700, heavy ? 0.95 : 0.4, (heavy ? 1.5 : 0.8) * near)
	tone(heavy ? 84 : 130, 27, heavy ? 0.6 : 0.3, (heavy ? 1.1 : 0.5) * near)
	burst(4200, 0.12, 0.35 * near, 0.02)
	tone(410, 170, 0.4, 0.07 * near, 0.3)
}

/** A rising servo growl, just before the jump. */
export function snarl(distance: number, pan = 0) {
	const near = falloff(distance)
	if (play('hound-crouch', 0.9 * near, { cutoff: muffle(distance), pan }))
		return
	tone(115, 330, 0.42, 0.32 * near)
	tone(173, 505, 0.42, 0.17 * near)
	burst(1700, 0.42, 0.24 * near)
}

export function leap(distance: number, pan = 0) {
	const near = falloff(distance)
	if (play('hound-leap', 0.8 * near, { cutoff: muffle(distance), pan })) return
	burst(1500, 0.22, 0.4)
}

export function snap() {
	if (play('hound-bite', 0.8)) return
	burst(5200, 0.045, 0.9)
	tone(2100, 880, 0.05, 0.22)
	burst(760, 0.2, 0.7, 0.02)
}

/** The capacitor whine rises while the laser settles. */
export function charge(distance: number, pan = 0) {
	const near = falloff(distance)
	if (play('sentinel-aim', 0.7 * near, { cutoff: muffle(distance), pan }))
		return
	tone(720, 1980, 0.95, 0.1 * near)
	tone(364, 1010, 0.95, 0.09 * near)
	tone(2640, 2640, 0.1, 0.11 * near, 0.89)
}

export function gunshot(distance: number, pan = 0) {
	const near = falloff(distance * 0.6)
	if (play('rifle-shot', RIFLE * near, { cutoff: muffle(distance), pan }))
		return
	burst(7200, 0.09, 1.05 * near)
	burst(1300, 0.34, 0.6 * near, 0.01)
	tone(215, 48, 0.12, 0.65 * near)
}

/** Pellets ringing off steel that has not failed yet. */
export function ricochet(distance: number, pan = 0) {
	const near = falloff(distance)
	if (play('metal-hit', 0.9 * near, { cutoff: muffle(distance), pan })) return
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
	if (takes.has('heartbeat-loop')) return
	const beats = health < 50 ? 4 : 2
	for (let i = 0; i < beats; i++) {
		tone(66, 38, 0.17, 0.6, 0.6 + i * 0.8)
		tone(58, 34, 0.19, 0.42, 0.78 + i * 0.8)
	}
}
