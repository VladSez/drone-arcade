/**
 * Positional sound for a Three.js game, using only Web Audio.
 *
 *   source → occlusion filter → gain ─┬→ HRTF panner → sfx bus ─┐
 *                                     └→ room send → reverb ────┤
 *   music ──────────────────────────────→ music bus (ducked) ───┼→ master → limiter
 *   ambience, interface ────────────────→ their own buses ──────┘
 *
 * Copy this into the project and adapt it. It has no dependency on Three.js:
 * positions are any object with x, y and z, in metres.
 */
export type Point = { x: number; y: number; z: number }
export type Bus = 'sfx' | 'ambience' | 'music' | 'interface'

export type Room = {
	/** Inside width, height and depth, in metres. */
	size: [number, number, number]
	/** Average share of sound the surfaces absorb: tile 0.03, concrete 0.05, wood 0.12, carpet or crowd 0.4. */
	absorption: number
	/** Share of the energy leaving through openings, 0 to 1. */
	open?: number
}

export type SoundOptions = {
	volume?: number
	/** Where the sound is. Leave it out for the player's own sounds and the interface. */
	at?: Point
	bus?: Bus
	/** Distance at which the sound is at full volume. Bigger for louder things: footstep 1, gun 4, explosion 8. */
	reach?: number
	/** How fast it fades beyond that: 1 halves the level per doubling, as outdoors. 0.1 to 0.3 keeps threats audible across a level. */
	rolloff?: number
	/** 0 = clear line of sight, 1 = fully behind something solid. */
	occlusion?: number
	delay?: number
	/** Play only the last seconds, for a recording that builds to its end. */
	last?: number
	/** Keeps this sound when voices run out: higher wins. */
	priority?: number
	cutoff?: number
	/** Random pitch change, as a share. */
	vary?: number
	/** Level sent to the room reverb. */
	wet?: number
}

type Voice = {
	source: AudioBufferSourceNode
	filter: BiquadFilterNode
	gain: GainNode
	panner?: PannerNode
	send?: GainNode
	score: number
}

const SPEED_OF_SOUND = 343
const EAR_SMOOTHING = 0.03

/** Seconds for the room's echo to fall by 60 dB (Sabine). */
export function reverbTime({ size: [w, h, d], absorption, open = 0 }: Room) {
	const surface = 2 * (w * h + h * d + w * d)
	const lost = surface * (absorption * (1 - open) + open)
	// Air itself absorbs treble, which stops huge rooms from ringing forever.
	return Math.min(8, (0.161 * w * h * d) / (lost + 0.004 * w * h * d))
}

/** Builds a stereo impulse response from the room's shape: early echoes, then a darkening tail. */
export function makeImpulse(audio: BaseAudioContext, room: Room) {
	const decay = reverbTime(room)
	const rate = audio.sampleRate
	const impulse = audio.createBuffer(
		2,
		Math.ceil(rate * Math.min(decay * 1.1, 6)),
		rate,
	)
	const [w, h, d] = room.size
	const mean = (4 * w * h * d) / (2 * (w * h + h * d + w * d))
	// The tail starts once echoes are too dense to tell apart.
	const start = Math.floor(((2 * mean) / SPEED_OF_SOUND) * rate)
	let seed = 1
	const random = () => {
		seed = (seed * 48271) % 2147483647
		return seed / 1073741823.5 - 1
	}
	const reflect = Math.sqrt(1 - Math.min(0.99, room.absorption))
	for (let ear = 0; ear < 2; ear++) {
		const samples = impulse.getChannelData(ear)
		let low = 0
		for (let i = start; i < samples.length; i++) {
			const time = i / rate
			// Treble dies first: close a one-pole filter as the tail ages.
			const open = 0.12 + 0.6 * Math.exp((-4 * time) / decay)
			low += (random() - low) * open
			const fadeIn = Math.min(1, (i - start) / (0.02 * rate))
			samples[i] =
				(low / Math.sqrt(open / (2 - open))) *
				fadeIn *
				0.2 *
				10 ** ((-3 * time) / decay)
		}
		// First and second bounces off each pair of walls, for a listener near the middle.
		for (const [axis, length] of [w, h, d].entries()) {
			for (let order = 1; order <= 2; order++) {
				for (const side of [0.42, 0.58]) {
					const path = 2 * length * (order - 1) + 2 * length * side
					const offset =
						axis === 0 ? (ear ? 1 : -1) * (side < 0.5 ? 1 : -1) * 0.0003 : 0
					const index = Math.floor((path / SPEED_OF_SOUND + offset) * rate)
					if (index > 0 && index < samples.length)
						samples[index] += (reflect ** order * 1.6) / Math.max(1, path * 0.3)
				}
			}
		}
	}
	return impulse
}

export function makeAudio(
	audio: BaseAudioContext,
	{ voices: limit = 32, air = 0.04 } = {},
) {
	// `air` is how quickly distance dulls a sound: 0.04 is natural, 0.14 is a strong cue in a small level.
	const master = audio.createGain()
	const limiter = audio.createDynamicsCompressor()
	limiter.threshold.value = -6
	limiter.knee.value = 4
	limiter.ratio.value = 16
	limiter.attack.value = 0.002
	limiter.release.value = 0.18
	// The compressor reacts too late for the first milliseconds of a blast, so a
	// curve that is straight up to 0.7 and then bends keeps the peak below 1.
	const range = 8
	const scale = audio.createGain()
	scale.gain.value = 1 / range
	const ceiling = audio.createWaveShaper()
	ceiling.curve = Float32Array.from({ length: 8193 }, (_, i) => {
		const x = (i / 4096 - 1) * range
		const size = Math.abs(x)
		return (
			Math.sign(x) *
			(size < 0.7 ? size : 0.7 + 0.29 * Math.tanh((size - 0.7) / 0.29))
		)
	})
	master
		.connect(limiter)
		.connect(scale)
		.connect(ceiling)
		.connect(audio.destination)
	const buses = {} as Record<Bus, GainNode>
	for (const name of ['sfx', 'ambience', 'music', 'interface'] as const) {
		buses[name] = audio.createGain()
		buses[name].connect(master)
	}
	/** Sits between the music and its bus, so ducking never fights the volume setting. */
	const duck = audio.createGain()
	duck.connect(buses.music)
	const send = audio.createGain()
	let reverb:
		{ convolver: ConvolverNode; input: GainNode; output: GainNode } | undefined

	const takes = new Map<string, AudioBuffer[]>()
	const lastTake = new Map<string, AudioBuffer>()
	const levels = new WeakMap<AudioBuffer, number>()
	const active = new Set<Voice>()
	const loops = new Map<string, Voice>()
	const ear = { x: 0, y: 0, z: 0 }

	/** Crossfades to another room. Call it when the player crosses into a new space. */
	function setRoom(room: Room, fade = 0.6) {
		const now = audio.currentTime
		const convolver = audio.createConvolver()
		convolver.buffer = makeImpulse(audio, room)
		const input = audio.createGain()
		const output = audio.createGain()
		send.connect(input).connect(convolver).connect(output).connect(buses.sfx)
		output.gain.setValueAtTime(reverb ? 0 : 1, now)
		output.gain.linearRampToValueAtTime(1, now + fade)
		const old = reverb
		reverb = { convolver, input, output }
		if (!old) return
		// Stop feeding the old room, but let its tail ring out.
		old.input.gain.setTargetAtTime(0, now, fade / 3)
		const tail = (old.convolver.buffer?.duration ?? 1) + fade * 2
		setTimeout(() => {
			send.disconnect(old.input)
			old.output.disconnect()
		}, tail * 1000)
	}

	/** Moves the ears. Call once a frame with the camera's position, forward and up vectors. */
	function listen(
		position: Point,
		forward: Point,
		up: Point = { x: 0, y: 1, z: 0 },
	) {
		Object.assign(ear, { x: position.x, y: position.y, z: position.z })
		const { listener, currentTime } = audio
		if (!listener.positionX) {
			// Older Firefox has only the deprecated setters.
			listener.setPosition(position.x, position.y, position.z)
			listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z)
			return
		}
		const ease = (param: AudioParam, value: number) =>
			param.setTargetAtTime(value, currentTime, EAR_SMOOTHING)
		ease(listener.positionX, position.x)
		ease(listener.positionY, position.y)
		ease(listener.positionZ, position.z)
		ease(listener.forwardX, forward.x)
		ease(listener.forwardY, forward.y)
		ease(listener.forwardZ, forward.z)
		ease(listener.upX, up.x)
		ease(listener.upY, up.y)
		ease(listener.upZ, up.z)
	}

	/** Adds one take of a sound. Several takes under one name play in random order. */
	function add(name: string, buffer: AudioBuffer) {
		levels.set(buffer, evenOut(buffer))
		takes.set(name, [...(takes.get(name) ?? []), buffer])
	}

	function pick(name: string) {
		const all = takes.get(name)
		if (!all) return
		const fresh = all.filter((take) => take !== lastTake.get(name))
		const choices = fresh.length ? fresh : all
		const take = choices[Math.floor(Math.random() * choices.length)]
		lastTake.set(name, take)
		return take
	}

	function distance(at: Point) {
		return Math.hypot(at.x - ear.x, at.y - ear.y, at.z - ear.z)
	}

	/** Air dulls a distant sound; something in the way dulls it far more. */
	function brightness(metres: number, occlusion: number, cutoff: number) {
		const clear = 20000 / (1 + metres * air)
		return Math.max(
			200,
			Math.min(cutoff, clear * (1 - occlusion) + 900 * occlusion),
		)
	}

	function place(voice: Voice, at: Point, now: number, smooth: number) {
		const { panner } = voice
		if (!panner) return
		for (const [param, value] of [
			[panner.positionX, at.x],
			[panner.positionY, at.y],
			[panner.positionZ, at.z],
		] as const) {
			if (smooth) param.setTargetAtTime(value, now, smooth)
			else param.value = value
		}
	}

	function make(
		take: AudioBuffer,
		{
			at,
			bus = 'sfx',
			reach = 1.5,
			rolloff = 1,
			wet = 0.35,
			cutoff = 20000,
			occlusion = 0,
		}: SoundOptions,
	): Voice {
		const source = audio.createBufferSource()
		source.buffer = take
		const filter = audio.createBiquadFilter()
		filter.type = 'lowpass'
		filter.Q.value = 0.5
		filter.frequency.value = brightness(
			at ? distance(at) : 0,
			occlusion,
			cutoff,
		)
		const gain = audio.createGain()
		source.connect(filter).connect(gain)
		const voice: Voice = { source, filter, gain, score: 0 }
		if (at) {
			const panner = audio.createPanner()
			panner.panningModel = 'HRTF'
			panner.distanceModel = 'inverse'
			panner.refDistance = reach
			panner.rolloffFactor = rolloff
			voice.panner = panner
			place(voice, at, 0, 0)
			gain.connect(panner).connect(bus === 'music' ? duck : buses[bus])
		} else gain.connect(bus === 'music' ? duck : buses[bus])
		if (wet && (bus === 'sfx' || at)) {
			voice.send = audio.createGain()
			voice.send.gain.value = at
				? wet * Math.sqrt(direct(distance(at), reach, rolloff))
				: wet
			gain.connect(voice.send).connect(send)
		}
		return voice
	}

	/** Level of the direct sound at a distance: the panner's own formula. The echo falls only as its square root, which is what makes things sound far away. */
	function direct(metres: number, reach: number, rolloff: number) {
		return reach / (reach + rolloff * Math.max(0, metres - reach))
	}

	function drop(voice: Voice) {
		active.delete(voice)
		voice.panner?.disconnect()
		voice.send?.disconnect()
		voice.gain.disconnect()
	}

	/** Plays a random take once. Returns false if the recording is missing, so the caller can synthesise instead. */
	function play(name: string, options: SoundOptions = {}) {
		const take = pick(name)
		if (!take) return false
		const {
			volume = 1,
			at,
			delay = 0,
			last = Infinity,
			priority = 0,
			occlusion = 0,
			vary = 0.04,
			reach = 1.5,
			rolloff = 1,
		} = options
		const metres = at ? distance(at) : 0
		// Occluded sounds also lose level, 6 dB when fully blocked.
		const loudness = volume * (1 - 0.5 * occlusion)
		const score = priority * 100 + loudness * direct(metres, reach, rolloff)
		if (active.size >= limit) {
			let weakest: Voice | undefined
			for (const voice of active)
				if (!weakest || voice.score < weakest.score) weakest = voice
			if (!weakest || weakest.score >= score) return true
			weakest.gain.gain.setTargetAtTime(0, audio.currentTime, 0.01)
			weakest.source.stop(audio.currentTime + 0.05)
			active.delete(weakest)
		}
		const voice = make(take, options)
		voice.score = score
		voice.gain.gain.value = loudness * (levels.get(take) ?? 1)
		voice.source.playbackRate.value = 1 + (Math.random() * 2 - 1) * vary
		voice.source.onended = () => drop(voice)
		active.add(voice)
		voice.source.start(
			audio.currentTime + delay,
			Math.max(0, take.duration - last),
		)
		return true
	}

	/** Starts, moves or fades a continuous sound. Call every frame; volume 0 silences it. */
	function loop(
		name: string,
		options: SoundOptions & { id?: string; rate?: number; fade?: number } = {},
	) {
		const {
			id = name,
			volume = 1,
			at,
			rate = 1,
			fade = 0.08,
			occlusion = 0,
			cutoff = 20000,
			reach = 1.5,
			rolloff = 1,
			wet = 0.35,
		} = options
		const take = takes.get(name)?.[0]
		if (!take) return false
		let voice = loops.get(id)
		if (!voice) {
			if (!volume) return true
			voice = make(take, options)
			voice.source.loop = true
			voice.gain.gain.value = 0
			// Music starts at its beginning. Copies of one hum must not run in step.
			voice.source.start(
				0,
				options.bus === 'music' ? 0 : Math.random() * take.duration,
			)
			loops.set(id, voice)
		}
		const now = audio.currentTime
		const metres = at ? distance(at) : 0
		voice.gain.gain.setTargetAtTime(
			volume * (1 - 0.5 * occlusion) * (levels.get(take) ?? 1),
			now,
			fade,
		)
		voice.source.playbackRate.setTargetAtTime(rate, now, 0.05)
		if (at) {
			place(voice, at, now, EAR_SMOOTHING)
			voice.filter.frequency.setTargetAtTime(
				brightness(metres, occlusion, cutoff),
				now,
				0.08,
			)
			voice.send?.gain.setTargetAtTime(
				wet * Math.sqrt(direct(metres, reach, rolloff)),
				now,
				0.1,
			)
		}
		return true
	}

	/** Ends one loop for good, for something that was destroyed. */
	function stopLoop(id: string, fade = 0.05) {
		const voice = loops.get(id)
		if (!voice) return
		loops.delete(id)
		voice.gain.gain.setTargetAtTime(0, audio.currentTime, fade)
		voice.source.onended = () => drop(voice)
		voice.source.stop(audio.currentTime + fade * 6)
	}

	/** Pulls the music back for a moment so an important sound reads. */
	function dip(depth = 0.45, hold = 0.25, release = 0.5) {
		const now = audio.currentTime
		duck.gain.cancelScheduledValues(now)
		duck.gain.setTargetAtTime(1 - depth, now, 0.02)
		duck.gain.setTargetAtTime(1, now + hold, release / 3)
	}

	function setVolume(bus: Bus | 'master', volume: number) {
		const node = bus === 'master' ? master : buses[bus]
		node.gain.setTargetAtTime(volume, audio.currentTime, 0.02)
	}

	return {
		add,
		buses,
		dip,
		distance,
		has: (name: string) => takes.has(name),
		level: (buffer: AudioBuffer) => levels.get(buffer) ?? 1,
		listen,
		loop,
		loops: () => loops.keys(),
		master,
		play,
		setRoom,
		setVolume,
		stopLoop,
		takes: (name: string) => takes.get(name),
		voices: () => active.size + loops.size,
	}
}

/** Takes are recorded at different volumes. Match the loudest 0.3 s of each. */
function evenOut(buffer: AudioBuffer) {
	const samples = buffer.getChannelData(0)
	const step = Math.max(1, Math.floor(buffer.sampleRate * 0.1))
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

/**
 * How blocked the path is, from 0 to 1: tests the straight line plus one either
 * side and one above, so sound opens up gradually as something rounds a corner.
 * `clear` should report whether a segment is free of walls and cover.
 */
export function occlusionBetween(
	ear: Point,
	at: Point,
	clear: (from: Point, to: Point) => boolean,
	width = 0.6,
) {
	const x = at.x - ear.x
	const z = at.z - ear.z
	const length = Math.hypot(x, z) || 1
	const side = { x: (-z / length) * width, z: (x / length) * width }
	const paths = [
		{ weight: 0.4, dx: 0, dy: 0, dz: 0 },
		{ weight: 0.2, dx: side.x, dy: 0, dz: side.z },
		{ weight: 0.2, dx: -side.x, dy: 0, dz: -side.z },
		{ weight: 0.2, dx: 0, dy: width, dz: 0 },
	]
	let blocked = 0
	for (const { weight, dx, dy, dz } of paths)
		if (!clear(ear, { x: at.x + dx, y: at.y + dy, z: at.z + dz }))
			blocked += weight
	return blocked
}
